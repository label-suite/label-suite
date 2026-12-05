"""Unit tests for ``AuditRecorder.record`` (``app/core/audit.py``), without a database.

The pure rules of spec ``audit-log``: the eight rejection reasons, the value and size
limits, the change and event shapes, the no-change case, messages that never carry a
value, and the three shapes a personal-data cell is written in (a value moved to
``pii_values``, a cell that had no value, a record with no personal value). A plain
unbound ``Session`` stands in for the caller's session: ``add`` needs no connection, and
``session.new`` shows exactly what was added. The registry and the clock come in through
the constructor (backend-agent-rules B13).
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.core.audit import (
    MAX_PAYLOAD_BYTES,
    SYSTEM_ACTOR_ROLE,
    AuditActor,
    AuditEntry,
    AuditEntryError,
    AuditEvent,
    AuditRecorder,
    AuditValue,
)
from app.core.audit_registry import AuditActionSpec, AuditFieldSpec, AuditRegistry

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
USER_ID = uuid.uuid4()
TASK_ID = uuid.uuid4()
CANARY_VALUE = "CANARY-value-9f3a"

REGISTRY = AuditRegistry(
    (
        AuditActionSpec(
            "sample.updated",
            "sample",
            "change",
            "forbidden",
            (
                AuditFieldSpec("email", pii=True),
                AuditFieldSpec("status", pii=False, max_length=64),
                AuditFieldSpec("mode", pii=False, allowed_values=frozenset({"manual", "auto"})),
                AuditFieldSpec("tags", pii=False),
            ),
        ),
        AuditActionSpec(
            "sample.flagged",
            "sample",
            "event",
            "required",
            tuple(AuditFieldSpec(f"part{i}", pii=False, max_length=1024) for i in range(20)),
        ),
        AuditActionSpec(
            "sample.noted", "sample", "change", "optional", (AuditFieldSpec("note", pii=False),)
        ),
        AuditActionSpec(
            "sample.signed",
            "sample",
            "event",
            "forbidden",
            (AuditFieldSpec("signer", pii=True), AuditFieldSpec("kind", pii=False)),
        ),
    )
)


@pytest.fixture
def session() -> Session:
    return Session()


@pytest.fixture
def recorder() -> AuditRecorder:
    return AuditRecorder(registry=REGISTRY, clock=lambda: NOW)


def _entry(**overrides: Any) -> AuditEntry:
    values: dict[str, Any] = {
        "action": "sample.updated",
        "target_type": "sample",
        "target_id": "sample-1",
        "actor": AuditActor.user(USER_ID, "super_admin"),
        "before": {"status": "draft"},
        "after": {"status": "published"},
    } | overrides
    return AuditEntry(**values)


def _reject(recorder: AuditRecorder, session: Session, entry: AuditEntry) -> AuditEntryError:
    with pytest.raises(AuditEntryError) as caught:
        recorder.record(session, entry)
    assert list(session.new) == []
    return caught.value


def test_a_change_adds_one_event_with_only_the_changed_fields(
    recorder: AuditRecorder, session: Session
) -> None:
    entry = _entry(
        before={"email": "a@example.com", "status": "draft"},
        after={"email": "a@example.com", "status": "published"},
    )

    event = recorder.record(session, entry)

    assert isinstance(event, AuditEvent)
    assert list(session.new) == [event]
    assert event.payload_summary == {
        "changes": {"status": {"from": "draft", "to": "published"}},
        "details": {},
    }
    assert (event.action, event.target_type, event.target_id) == (
        "sample.updated",
        "sample",
        "sample-1",
    )
    assert (event.actor_user_id, event.actor_role) == (USER_ID, "super_admin")
    assert event.task_id is None
    assert event.occurred_at == NOW
    assert event.request_id is None
    assert event.pii_values is None


def test_an_unchanged_value_adds_nothing_and_is_not_an_error(
    recorder: AuditRecorder, session: Session
) -> None:
    entry = _entry(before={"status": "draft"}, after={"status": "draft"})

    assert recorder.record(session, entry) is None
    assert list(session.new) == []


def test_a_personal_value_moves_to_pii_values_and_its_cells_are_marked(
    recorder: AuditRecorder, session: Session
) -> None:
    entry = _entry(
        before={"email": "a@example.com", "status": "draft"},
        after={"email": "b@example.com", "status": "published"},
    )

    event = recorder.record(session, entry)

    assert event is not None
    assert event.payload_summary == {
        "changes": {
            "email": {"from": None, "to": None},
            "status": {"from": "draft", "to": "published"},
        },
        "details": {},
        "pii": {"changes": {"email": ["from", "to"]}, "details": []},
    }
    assert event.pii_values == {
        "changes": {"email": {"from": "a@example.com", "to": "b@example.com"}},
        "details": {},
    }
    assert "a@example.com" not in json.dumps(event.payload_summary)


def test_a_personal_cell_that_had_no_value_is_not_marked(
    recorder: AuditRecorder, session: Session
) -> None:
    event = recorder.record(session, _entry(before={}, after={"email": "b@example.com"}))

    assert event is not None
    assert event.payload_summary["changes"] == {"email": {"from": None, "to": None}}
    assert event.payload_summary["pii"] == {"changes": {"email": ["to"]}, "details": []}
    assert event.pii_values == {"changes": {"email": {"to": "b@example.com"}}, "details": {}}


@pytest.mark.parametrize("signer", ["Amy", "", False, 0], ids=["text", "empty", "false", "zero"])
def test_a_personal_details_value_moves_even_when_falsy_and_is_listed_by_name(
    recorder: AuditRecorder, session: Session, signer: AuditValue
) -> None:
    details: dict[str, AuditValue] = {"signer": signer, "kind": "x"}
    entry = _entry(action="sample.signed", before={}, after={}, details=details)

    event = recorder.record(session, entry)

    assert event is not None
    assert event.payload_summary == {
        "changes": {},
        "details": {"kind": "x", "signer": None},
        "pii": {"changes": {}, "details": ["signer"]},
    }
    assert event.pii_values == {"changes": {}, "details": {"signer": signer}}


@pytest.mark.parametrize(
    "overrides",
    [
        {},
        {
            "before": {"email": "a@example.com", "status": "draft"},
            "after": {"email": "a@example.com", "status": "published"},
        },
        {"action": "sample.signed", "before": {}, "after": {}, "details": {"signer": None}},
    ],
    ids=["non-personal-change-only", "unchanged-personal-value", "null-personal-detail"],
)
def test_a_record_without_personal_values_keeps_no_personal_data(
    recorder: AuditRecorder, session: Session, overrides: dict[str, Any]
) -> None:
    event = recorder.record(session, _entry(**overrides))

    assert event is not None
    assert "pii" not in event.payload_summary
    assert event.pii_values is None


def test_a_field_missing_on_one_side_is_recorded_as_null(
    recorder: AuditRecorder, session: Session
) -> None:
    event = recorder.record(session, _entry(before={}, after={"tags": ["x", 1, 2.5, True]}))

    assert event is not None
    assert event.payload_summary["changes"] == {"tags": {"from": None, "to": ["x", 1, 2.5, True]}}


def test_an_event_records_details_only(recorder: AuditRecorder, session: Session) -> None:
    entry = _entry(
        action="sample.flagged",
        actor=AuditActor.system(),
        task_id=TASK_ID,
        before={},
        after={},
        details={"part0": "x"},
    )

    event = recorder.record(session, entry)

    assert event is not None
    assert event.payload_summary == {"changes": {}, "details": {"part0": "x"}}
    assert (event.actor_user_id, event.actor_role) == (None, SYSTEM_ACTOR_ROLE)
    assert event.task_id == TASK_ID


def test_two_calls_in_one_session_add_two_events(recorder: AuditRecorder, session: Session) -> None:
    first = recorder.record(session, _entry())
    second = recorder.record(session, _entry(after={"status": "archived"}))

    assert first is not None and second is not None
    assert first is not second
    assert set(session.new) == {first, second}


def test_the_summary_is_a_copy_the_caller_cannot_change(
    recorder: AuditRecorder, session: Session
) -> None:
    tags: list[AuditValue] = ["a"]
    event = recorder.record(session, _entry(before={}, after={"tags": tags}))
    tags.append("b")

    assert event is not None
    assert event.payload_summary["changes"]["tags"]["to"] == ["a"]


@pytest.mark.parametrize(
    ("entry", "reason", "field"),
    [
        (_entry(action="sample.unknown"), "unregistered_action", None),
        (_entry(target_type="user"), "target_mismatch", None),
        (_entry(target_id=""), "target_mismatch", None),
        (_entry(target_id="x" * 65), "target_mismatch", None),
        (_entry(actor=AuditActor.user(USER_ID, "annotator")), "invalid_actor", None),
        (_entry(actor=AuditActor.user(USER_ID, "reviewer")), "invalid_actor", None),
        (_entry(actor=AuditActor.user(USER_ID, "project_leader")), "invalid_actor", None),
        (_entry(actor=AuditActor.user(USER_ID, SYSTEM_ACTOR_ROLE)), "invalid_actor", None),
        (_entry(actor=AuditActor(None, "super_admin")), "invalid_actor", None),
        (_entry(task_id=TASK_ID), "task_scope", None),
        (_entry(action="sample.flagged", before={}, after={}), "task_scope", None),
        (_entry(before={}, after={}), "kind_mismatch", None),
        (
            _entry(action="sample.flagged", task_id=TASK_ID, before={"part0": "x"}, after={}),
            "kind_mismatch",
            None,
        ),
        (_entry(after={"status": "x", "note": CANARY_VALUE}), "unknown_field", "note"),
        (_entry(details={"note": CANARY_VALUE}), "unknown_field", "note"),
        (_entry(before={}, after={"answer": CANARY_VALUE}), "unknown_field", "answer"),
        (_entry(before={}, after={"ground_truth": CANARY_VALUE}), "unknown_field", "ground_truth"),
    ],
    ids=[
        "unregistered-action",
        "other-target-type",
        "empty-target-id",
        "65-char-target-id",
        "task-role-annotator",
        "task-role-reviewer",
        "task-role-project-leader",
        "user-acting-as-system",
        "no-user-with-a-person-role",
        "task-on-a-task-free-action",
        "no-task-on-a-task-action",
        "change-without-values",
        "event-with-values",
        "unregistered-after-field",
        "unregistered-details-field",
        "answer-field",
        "ground-truth-field",
    ],
)
def test_an_entry_that_does_not_match_its_registration_is_rejected(
    recorder: AuditRecorder,
    session: Session,
    entry: AuditEntry,
    reason: str,
    field: str | None,
) -> None:
    error = _reject(recorder, session, entry)

    assert (error.reason, error.action, error.field) == (reason, entry.action, field)
    assert isinstance(error, ValueError)
    assert CANARY_VALUE not in str(error)


@pytest.mark.parametrize("role", ["user", "super_admin"])
def test_a_system_role_is_accepted_as_the_actor(
    recorder: AuditRecorder, session: Session, role: str
) -> None:
    event = recorder.record(session, _entry(actor=AuditActor.user(USER_ID, role)))

    assert event is not None
    assert event.actor_role == role


def test_an_optional_task_may_be_given_or_left_out(
    recorder: AuditRecorder, session: Session
) -> None:
    for task_id in (None, TASK_ID):
        entry = _entry(action="sample.noted", task_id=task_id, before={}, after={"note": "n"})
        event = recorder.record(session, entry)
        assert event is not None
        assert event.task_id == task_id


@pytest.mark.parametrize(
    ("after", "field"),
    [
        ({"status": "x" * 65}, "status"),
        ({"tags": ["x" * 257]}, "tags"),
        ({"tags": {"nested": "x" * 257}}, "tags"),
        ({"mode": "other"}, "mode"),
        ({"mode": 1}, "mode"),
        ({"tags": float("nan")}, "tags"),
        ({"tags": float("inf")}, "tags"),
        ({"tags": ("a", "b")}, "tags"),
        ({"tags": {1: "a"}}, "tags"),
        ({"tags": b"bytes"}, "tags"),
        ({"tags": NOW}, "tags"),
    ],
    ids=[
        "65-chars-over-64",
        "string-in-a-list-over-256",
        "string-in-an-object-over-256",
        "outside-the-value-list",
        "non-string-on-a-value-list",
        "nan",
        "infinity",
        "tuple",
        "non-string-key",
        "bytes",
        "datetime",
    ],
)
def test_a_value_of_the_wrong_type_length_or_list_is_rejected(
    recorder: AuditRecorder, session: Session, after: dict[str, Any], field: str
) -> None:
    error = _reject(recorder, session, _entry(before={}, after=after))

    assert (error.reason, error.field) == ("invalid_value", field)
    assert "x" * 65 not in str(error)
    assert "other" not in str(error)


def test_the_value_list_and_the_length_limit_accept_their_bounds(
    recorder: AuditRecorder, session: Session
) -> None:
    entry = _entry(
        before={"mode": None, "status": None}, after={"mode": "auto", "status": "x" * 64}
    )

    assert recorder.record(session, entry) is not None


def _flagged(size: int) -> AuditEntry:
    """Return an event entry whose summary serializes to exactly ``size`` bytes."""
    details: dict[str, AuditValue] = {f"part{i}": "" for i in range(20)}
    empty = len(json.dumps({"changes": {}, "details": details}, sort_keys=True).encode())
    remaining = size - empty
    for i in range(20):
        take = min(1024, remaining)
        details[f"part{i}"] = "x" * take
        remaining -= take
    assert remaining == 0
    return _entry(
        action="sample.flagged",
        actor=AuditActor.system(),
        task_id=TASK_ID,
        before={},
        after={},
        details=details,
    )


def test_a_summary_of_exactly_the_limit_is_accepted(
    recorder: AuditRecorder, session: Session
) -> None:
    assert MAX_PAYLOAD_BYTES == 16384

    assert recorder.record(session, _flagged(MAX_PAYLOAD_BYTES)) is not None


def test_a_summary_one_byte_over_the_limit_is_rejected(
    recorder: AuditRecorder, session: Session
) -> None:
    error = _reject(recorder, session, _flagged(MAX_PAYLOAD_BYTES + 1))

    assert (error.reason, error.field) == ("payload_too_large", None)
    assert "xxxx" not in str(error)


def test_the_default_recorder_uses_the_shipped_registry(session: Session) -> None:
    error = _reject(AuditRecorder(), session, _entry())

    assert error.reason == "unregistered_action"


def test_the_error_message_names_only_the_reason_the_action_and_the_field() -> None:
    error = AuditEntryError("unknown_field", "sample.updated", "note")

    assert str(error) == (
        "audit entry rejected: reason=unknown_field action=sample.updated field=note"
    )


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"details": {"tags": {"meta": {"answer": CANARY_VALUE}}}}, "tags"),
        ({"before": {}, "after": {"tags": {"ground_truth": CANARY_VALUE}}}, "tags"),
        ({"before": {}, "after": {"tags": [{"GROUND_TRUTH": CANARY_VALUE}]}}, "tags"),
        ({"before": {}, "after": {"tags": [[{"Answer_Text": CANARY_VALUE}]]}}, "tags"),
        ({"before": {}, "after": {"tags": {"resetLink": CANARY_VALUE}}}, "tags"),
    ],
    ids=[
        "answer-nested-in-details",
        "ground-truth-nested-in-after",
        "upper-case-key-in-a-list",
        "mixed-case-key-in-a-nested-list",
        "credential-key-nested-in-after",
    ],
)
def test_a_nested_key_follows_the_field_name_rules(
    recorder: AuditRecorder, session: Session, overrides: dict[str, Any], field: str
) -> None:
    error = _reject(recorder, session, _entry(**overrides))

    assert (error.reason, error.field) == ("invalid_value", field)
    assert CANARY_VALUE not in str(error)
    for key in ("answer", "ground_truth", "GROUND_TRUTH", "Answer_Text", "resetLink"):
        assert key not in str(error)


def test_nested_objects_and_lists_with_allowed_keys_are_recorded(
    recorder: AuditRecorder, session: Session
) -> None:
    value: AuditValue = {"labels": ["a", {"count": 2, "notes": [None, 1.5]}], "ok": True}

    event = recorder.record(session, _entry(before={}, after={"tags": value}))

    assert event is not None
    assert event.payload_summary["changes"]["tags"]["to"] == value
