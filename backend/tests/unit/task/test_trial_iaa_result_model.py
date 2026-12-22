"""Unit tests for the names, columns and JSON type of the trial IAA result model (design D2).

Covers the model side of the spec ``database-migration`` requirement "試標 IAA 結果表在兩種
資料庫上可升可降": the constraint names are exactly the three the spec lists, none is longer
than PostgreSQL's 63 characters (it truncates silently), and ``result_payload`` stores Python
``None`` as SQL ``NULL`` on both tiers, so its NOT NULL can reject it. The database side is in
``tests/integration/test_trial_iaa_result_migration.py``.
"""

import pytest
from sqlalchemy import CHAR, JSON, Integer, String, Table, Uuid
from sqlalchemy.dialects import postgresql, sqlite

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.models import TaskTrialIaaResult

POSTGRES_NAME_LIMIT = 63
EXPECTED_NAMES = {
    "pk_task_trial_iaa_result",
    "fk_task_trial_iaa_result_trial_round_id_task_trial_round",
    "ck_task_trial_iaa_result_result_schema_version_positive",
}
EXPECTED_COLUMNS = {
    "trial_round_id": Uuid,
    "result_schema_version": Integer,
    "algorithm_version": String,
    "input_digest": CHAR,
    "result_payload": JSON,
    "computed_at": UtcDateTime,
}


def _table() -> Table:
    return Base.metadata.tables[TaskTrialIaaResult.__tablename__]


def test_the_table_has_exactly_the_three_named_constraints_and_no_index() -> None:
    """試標 IAA 結果表的約束名稱在兩種資料庫相同: the model side."""
    names = {str(constraint.name) for constraint in _table().constraints}

    assert names == EXPECTED_NAMES
    assert not _table().indexes
    assert max(len(name) for name in names) <= POSTGRES_NAME_LIMIT


def test_the_table_has_exactly_six_required_columns() -> None:
    columns = _table().c

    assert _table().name == "task_trial_iaa_result"
    assert [column.name for column in columns] == list(EXPECTED_COLUMNS)
    assert not [column.name for column in columns if column.nullable]
    for name, column_type in EXPECTED_COLUMNS.items():
        assert type(columns[name].type) is column_type, name


def test_the_primary_key_is_the_cascading_foreign_key_to_the_round() -> None:
    (foreign_key,) = _table().foreign_keys

    assert [column.name for column in _table().primary_key] == ["trial_round_id"]
    assert foreign_key.parent.name == "trial_round_id"
    assert foreign_key.target_fullname == "task_trial_round.id"
    assert foreign_key.ondelete == "CASCADE"


def test_the_computed_time_defaults_to_the_shared_clock() -> None:
    default = _table().c.computed_at.default

    assert default is not None
    assert getattr(default.arg, "__wrapped__", default.arg) is utc_now


@pytest.mark.parametrize(
    ("dialect", "json_type"),
    [(sqlite.dialect(), JSON), (postgresql.dialect(), postgresql.JSONB)],
    ids=["sqlite", "postgresql"],
)
def test_the_payload_stores_none_as_sql_null(
    dialect: sqlite.dialect | postgresql.dialect, json_type: type[JSON]
) -> None:
    column_type = _table().c.result_payload.type.dialect_impl(dialect)

    assert isinstance(column_type, json_type)
    assert column_type.none_as_null is True
