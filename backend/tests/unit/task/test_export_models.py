"""The names, columns and types of the two export tables (export-files 4.1; design D14, D15).

What the database makes of them is in ``tests/integration/task/test_task_export_schema.py``.
"""

import re

import pytest
from sqlalchemy import CheckConstraint, Table
from sqlalchemy.dialects import postgresql, sqlite

from app.core.db import Base
from app.modules.task.export_rules import (
    EXPORT_FORMATS,
    EXPORT_SCOPES,
    EXPORT_STATUSES,
    EXPORT_TYPES,
)
from app.modules.task.models import TaskExport, TaskExportRun

EXPORT: Table = Base.metadata.tables[TaskExport.__tablename__]
RUN: Table = Base.metadata.tables[TaskExportRun.__tablename__]

REQUIRED = (
    *("id", "task_id", "requested_by_user_id", "requested_at", "status", "is_background"),
    *("export_format", "export_format_version", "conditions_version", "conditions_snapshot"),
    *("scope_type", "export_type", "request_idempotency_key", "request_digest"),
)
OPTIONAL = (
    *("exported_at", "completed_at", "row_count", "original_filename", "artifact_ref"),
    *("artifact_sha256", "artifact_size_bytes", "expires_at", "source_deleted_at", "failure_code"),
)
CHECKS = {
    f"ck_task_export_{name}"
    for name in (
        *("status_allowed", "export_format_allowed", "export_type_allowed", "scope_type_allowed"),
        *("export_format_version_positive", "conditions_version_positive"),
        *("row_count_not_negative", "artifact_size_bytes_not_negative", "expires_after_exported"),
        *("completed_at_with_status", "file_only_when_ready", "failure_code_only_when_failed"),
    )
}
KEYS = {
    "pk_task_export",
    "uq_task_export_task_id_id",
    "uq_task_export_task_id_requester_idempotency_key",
    "fk_task_export_task_id_task",
    "fk_task_export_requested_by_user_id_users",
}
RUN_NAMES = {
    "pk_task_export_run",
    "uq_task_export_run_export_id_position",
    "fk_task_export_run_task_export",
    "fk_task_export_run_task_run",
    "ck_task_export_run_position_positive",
}


def test_the_columns_are_those_of_the_dictionary() -> None:
    assert {column.name for column in EXPORT.c} == {*REQUIRED, *OPTIONAL}
    assert len(EXPORT.c) == 24
    assert {column.name for column in EXPORT.c if column.nullable} == set(OPTIONAL)
    assert [(column.name, column.nullable) for column in RUN.c] == [
        ("export_id", False),
        ("run_id", False),
        ("task_id", False),
        ("position", False),
    ]


def test_nothing_stores_that_an_export_is_revoked() -> None:
    """It is worked out at every download (R12), so there is nothing that could go stale."""
    names = [*(column.name for column in EXPORT.c), *EXPORT_STATUSES]

    assert [name for name in names if re.search("revo|archiv|expired", name)] == []


def test_every_name_is_given_once_and_fits() -> None:
    names = [str(constraint.name) for table in (EXPORT, RUN) for constraint in table.constraints]

    assert sorted(names) == sorted({*CHECKS, *KEYS, *RUN_NAMES})
    assert max(map(len, names)) <= 63
    assert not EXPORT.indexes
    assert not RUN.indexes


@pytest.mark.parametrize(
    ("name", "values"),
    [
        ("status", EXPORT_STATUSES),
        ("export_format", EXPORT_FORMATS),
        ("export_type", EXPORT_TYPES),
        ("scope_type", EXPORT_SCOPES),
    ],
)
def test_a_fixed_value_is_checked_against_its_list(name: str, values: tuple[str, ...]) -> None:
    [check] = [
        each
        for each in EXPORT.constraints
        if isinstance(each, CheckConstraint) and each.name == f"ck_task_export_{name}_allowed"
    ]

    assert re.findall("'([^']+)'", str(check.sqltext)) == list(values)
    assert max(map(len, values)) <= 16


def test_the_conditions_keep_their_spelling_and_are_never_null() -> None:
    """``jsonb`` would sort the keys and rewrite the numbers."""
    column = EXPORT.c.conditions_snapshot

    assert column.type.compile(postgresql.dialect()) == "JSON"
    assert column.type.compile(sqlite.dialect()) == "JSON"
    assert column.type.none_as_null is True


def test_deleting_goes_from_an_export_to_its_runs_only() -> None:
    rules = {
        str(key.name): key.ondelete
        for table in (EXPORT, RUN)
        for key in table.foreign_key_constraints
    }

    assert rules == {
        "fk_task_export_task_id_task": "RESTRICT",
        "fk_task_export_requested_by_user_id_users": "RESTRICT",
        "fk_task_export_run_task_export": "CASCADE",
        "fk_task_export_run_task_run": "RESTRICT",
    }
