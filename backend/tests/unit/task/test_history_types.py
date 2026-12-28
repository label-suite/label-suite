"""Unit tests of the values that go into and come out of the history (annotation-history D2, D5)."""

import uuid
from dataclasses import fields
from datetime import UTC, datetime

import pytest

from app.modules.task.history_types import (
    HistoryActor,
    HistoryContentRow,
    HistoryEntryError,
    HistoryRow,
    HistoryTimedRow,
    ShownTiming,
    TimedUnitActivity,
    UnitActivity,
    WorkTiming,
    acting_as,
)
from app.modules.task.work_states import HISTORY_ACTIONS

STARTED = datetime(2026, 12, 23, 2, 0, tzinfo=UTC)


def _names(model: type) -> set[str]:
    return {field.name for field in fields(model)}


def test_a_row_has_no_field_for_content_time_source_or_actor_number() -> None:
    assert _names(HistoryRow) == {"id", "assignment_id", "actor", "action", "occurred_at"}
    assert _names(HistoryActor) == {"acting_as", "name", "deleted_code"}


def test_each_row_type_adds_its_own_fields_to_the_one_before() -> None:
    content = {"output_key", "reason", "snapshot", "source_id", "actor_no"}

    assert _names(HistoryContentRow) == _names(HistoryRow) | content
    assert _names(HistoryTimedRow) == _names(HistoryContentRow) | {"timing"}
    assert _names(TimedUnitActivity) == _names(UnitActivity) | {"total"}


def test_a_shown_time_does_not_tell_when_the_work_began() -> None:
    assert _names(ShownTiming) == {"state", "lead_time_ms"}


def test_the_beginning_of_the_work_cannot_be_left_out() -> None:
    assert WorkTiming.measured(STARTED, 60_000) == WorkTiming(STARTED, 60_000)
    assert WorkTiming.unknown(STARTED) == WorkTiming(STARTED, None)
    makers = {name for name, item in vars(WorkTiming).items() if isinstance(item, classmethod)}
    assert makers == {"measured", "unknown"}
    with pytest.raises(TypeError):
        WorkTiming.unknown()  # type: ignore[call-arg]


@pytest.mark.parametrize("action", HISTORY_ACTIONS)
def test_only_a_reviewer_who_adjudicated_was_an_arbiter(action: str) -> None:
    arbiter = action == "adjudicated"

    assert acting_as("reviewer", action) == ("arbiter" if arbiter else "reviewer")
    assert acting_as("project_leader", action) == "project_leader"
    assert acting_as("annotator", action) == "annotator"


def test_an_unknown_role_is_refused_without_naming_it() -> None:
    with pytest.raises(ValueError, match="unknown task role") as raised:
        acting_as("CANARY-role", "submitted")

    assert "CANARY" not in str(raised.value)


def test_the_error_of_a_refused_write_names_only_its_fixed_parts() -> None:
    error = HistoryEntryError("protected_key", "submitted", "gold")

    assert (error.reason, error.action, error.key) == ("protected_key", "submitted", "gold")
    assert str(error) == "protected_key submitted gold"
    assert str(HistoryEntryError("empty_write")) == "empty_write"


def test_rows_of_the_same_event_compare_by_value() -> None:
    row = {
        "id": uuid.uuid4(),
        "assignment_id": uuid.uuid4(),
        "actor": HistoryActor(acting_as="annotator", name="Annotator One", deleted_code=None),
        "action": "submitted",
        "occurred_at": STARTED,
    }

    assert HistoryRow(**row) == HistoryRow(**row)
