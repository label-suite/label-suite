"""Unit tests for the names and JSON types of the nine annotation work models (design D3a, D3b).

``NAMING_CONVENTION`` builds a name from the first column only, so several constraints of
these tables would collide without an explicit name (submission-tables system-design
§約束命名). These tests read ``Base.metadata`` and ask that every primary key, unique,
foreign key, CHECK and index of the nine tables has a name, that no two share one, that
none is longer than PostgreSQL's 63 characters (it truncates silently) and that the set is
exactly the one the system design lists. They also ask that the three JSON columns store
Python ``None`` as SQL ``NULL`` on both tiers, so a NOT NULL or a CHECK can reject it.
"""

from collections.abc import Iterator

import pytest
from sqlalchemy import JSON, Table
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.types import TypeEngine

from app.core.db import Base
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)

POSTGRES_NAME_LIMIT = 63

EXPECTED_NAMES: dict[str, set[str]] = {
    "task_run_cycle": {
        "pk_task_run_cycle",
        "uq_task_run_cycle_task_id_id",
        "uq_task_run_cycle_task_id_cycle_no",
        "ix_task_run_cycle_task_id_open",
        "fk_task_run_cycle_task_id_task",
        "fk_task_run_cycle_config_version",
        "fk_task_run_cycle_dataset_version_id_dataset_version",
        "ck_task_run_cycle_cycle_no_positive",
        "ck_task_run_cycle_closed_pair",
        "ck_task_run_cycle_close_reason_allowed",
    },
    "task_trial_round": {
        "pk_task_trial_round",
        "uq_task_trial_round_task_id_id",
        "uq_task_trial_round_cycle_id_round_no",
        "fk_task_trial_round_task_run_cycle",
        "fk_task_trial_round_guideline_version",
        "fk_task_trial_round_created_by_user_id_users",
        "ck_task_trial_round_round_no_positive",
        "ck_task_trial_round_sampling_value_positive",
        "ck_task_trial_round_prior_findings_required",
        "ck_task_trial_round_guideline_change_required",
        "ck_task_trial_round_iaa_status_allowed",
    },
    "task_sample_snapshot": {
        "pk_task_sample_snapshot",
        "fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle",
        "fk_task_sample_snapshot_locked_by_user_id_users",
        "ck_task_sample_snapshot_requested_sampling_value_positive",
        "ck_task_sample_snapshot_min_annotators_minimum",
    },
    "task_run": {
        "pk_task_run",
        "uq_task_run_task_id_id",
        "uq_task_run_id_cycle_id",
        "uq_task_run_sample_snapshot_id",
        "uq_task_run_trial_round_id_publication_key",
        "ix_task_run_task_id_official_publication_key",
        "ix_task_run_task_id_official",
        "fk_task_run_task_run_cycle",
        "fk_task_run_task_trial_round",
        "fk_task_run_guideline_version",
        "fk_task_run_sample_snapshot_id_task_sample_snapshot",
        "fk_task_run_created_by_user_id_users",
        "ck_task_run_run_type_allowed",
        "ck_task_run_official_without_round",
        "ck_task_run_item_count_positive",
    },
    "task_run_item": {
        "pk_task_run_item",
        "uq_task_run_item_cycle_id_dataset_item_id",
        "uq_task_run_item_run_id_list_position",
        "fk_task_run_item_task_run_id_task_run",
        "fk_task_run_item_task_run_cycle",
        "fk_task_run_item_dataset_item_id_dataset_item",
        "ck_task_run_item_list_position_positive",
        "ix_task_run_item_dataset_item_id",
    },
    "task_annotation_assignment": {
        "pk_task_annotation_assignment",
        "uq_task_annotation_assignment_task_id_run_id_id",
        "uq_task_annotation_assignment_run_id_item_id_slot_no",
        "ix_task_annotation_assignment_task_id_assignee",
        "fk_task_annotation_assignment_task_run",
        "fk_task_annotation_assignment_task_run_item",
        "fk_task_annotation_assignment_assignee",
        "ck_task_annotation_assignment_slot_no_positive",
    },
    "submission": {
        "pk_submission",
        "uq_submission_task_id_id",
        "uq_submission_task_run_id_idempotency_key",
        "fk_submission_task_run",
        "fk_submission_submitted_by_membership",
        "ck_submission_status_allowed",
        "ck_submission_failed_has_code",
        "ck_submission_finished_has_time",
    },
    "annotation_record": {
        "pk_annotation_record",
        "ix_annotation_record_run_assignment_not_abandoned",
        "ix_annotation_record_task_id_author_status",
        "fk_annotation_record_assignment",
        "fk_annotation_record_author_membership",
        "ck_annotation_record_version_positive",
        "ck_annotation_record_status_allowed",
        "ck_annotation_record_submitted_has_time",
        "ck_annotation_record_abandoned_has_time",
    },
    "annotation_history_event": {
        "pk_annotation_history_event",
        "uq_annotation_history_event_run_assignment_event_no",
        "ix_annotation_history_event_occurred_at",
        "ix_annotation_history_event_account_session_id",
        "ix_annotation_history_event_assignment_actor_event_no",
        "fk_annotation_history_event_assignment",
        "fk_annotation_history_event_actor_membership",
        "fk_annotation_history_event_account_session",
        "ck_annotation_history_event_event_no_positive",
        "ck_annotation_history_event_action_allowed",
        "ck_annotation_history_event_snapshot_for_answer_changes",
        "ck_annotation_history_event_one_source_at_most",
        "ck_annotation_history_event_lead_time_nonnegative",
    },
}
"""Every constraint and index name of the nine tables, from system-design §約束命名."""

MODELS = (
    TaskRunCycle,
    TaskTrialRound,
    TaskSampleSnapshot,
    TaskRun,
    TaskRunItem,
    TaskAnnotationAssignment,
    Submission,
    AnnotationRecord,
    AnnotationHistoryEvent,
)

JSON_COLUMNS = (
    ("task_sample_snapshot", "target_agreement_overrides"),
    ("annotation_record", "answer_payload"),
    ("annotation_history_event", "result_snapshot"),
)


def _table(name: str) -> Table:
    return Base.metadata.tables[name]


def _names(table: Table) -> Iterator[str | None]:
    """Yield the name of every constraint and index on ``table``; ``None`` when unnamed."""
    for constraint in table.constraints:
        yield None if constraint.name is None else str(constraint.name)
    for index in table.indexes:
        yield None if index.name is None else str(index.name)


def test_the_nine_models_map_the_nine_tables() -> None:
    assert {model.__tablename__ for model in MODELS} == set(EXPECTED_NAMES)


@pytest.mark.parametrize("table_name", sorted(EXPECTED_NAMES))
def test_every_constraint_and_index_has_the_designed_name(table_name: str) -> None:
    names = list(_names(_table(table_name)))

    assert None not in names, f"{table_name} has an unnamed constraint or index"
    assert set(names) == EXPECTED_NAMES[table_name]


def test_no_two_constraints_or_indexes_share_a_name() -> None:
    names = [name for table_name in EXPECTED_NAMES for name in _names(_table(table_name))]

    duplicated = sorted({name for name in names if names.count(name) > 1 and name is not None})
    assert duplicated == []


def test_no_name_is_longer_than_postgresql_keeps() -> None:
    too_long = [
        name
        for table_name in EXPECTED_NAMES
        for name in _names(_table(table_name))
        if name is not None and len(name) > POSTGRES_NAME_LIMIT
    ]

    assert too_long == []


def _dialect_type(column_type: TypeEngine[object], dialect_name: str) -> TypeEngine[object]:
    dialect = postgresql.dialect() if dialect_name == "postgresql" else sqlite.dialect()
    return column_type.dialect_impl(dialect)


@pytest.mark.parametrize(("table_name", "column_name"), JSON_COLUMNS)
@pytest.mark.parametrize("dialect_name", ["sqlite", "postgresql"])
def test_a_json_column_stores_none_as_sql_null(
    table_name: str, column_name: str, dialect_name: str
) -> None:
    column_type = _dialect_type(_table(table_name).c[column_name].type, dialect_name)

    assert isinstance(column_type, JSON)
    assert column_type.none_as_null is True


@pytest.mark.parametrize(("table_name", "column_name"), JSON_COLUMNS)
def test_a_json_column_is_jsonb_on_postgresql(table_name: str, column_name: str) -> None:
    column_type = _dialect_type(_table(table_name).c[column_name].type, "postgresql")

    assert isinstance(column_type, postgresql.JSONB)
