"""Unit tests for ``summary_view`` (``app/core/audit.py``), without a database.

Spec ``audit-log`` "登錄的每個欄位標明是否為個資": every cell reads back as a value and
whether it was removed. A cell holding a value, a cell that never had one and a cleared
cell each have their own answer, and a record whose ``pii`` marks and ``pii_values`` do
not match is refused with ``AuditSummaryError``, whose message carries a fixed reason and
never a value. Records are built with ``AuditRecorder`` or as transient ``AuditEvent``
objects; nothing is flushed.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.core.audit import (
    AuditActor,
    AuditChangeView,
    AuditEntry,
    AuditEvent,
    AuditRecorder,
    AuditSlot,
    AuditSummaryError,
    AuditSummaryView,
    summary_view,
)
from app.core.audit_registry import AuditActionSpec, AuditFieldSpec, AuditRegistry

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
CANARY = "CANARY-pii-7d1c@example.com"

REGISTRY = AuditRegistry(
    (
        AuditActionSpec(
            "sample.updated",
            "sample",
            "change",
            "forbidden",
            (
                AuditFieldSpec("name", pii=True),
                AuditFieldSpec("email", pii=True),
                AuditFieldSpec("status", pii=False),
            ),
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


def _recorded(**overrides: Any) -> AuditEvent:
    values: dict[str, Any] = {
        "action": "sample.updated",
        "target_type": "sample",
        "target_id": "sample-1",
        "actor": AuditActor.user(uuid.uuid4(), "super_admin"),
    } | overrides
    event = AuditRecorder(registry=REGISTRY, clock=lambda: NOW).record(
        Session(), AuditEntry(**values)
    )
    assert event is not None
    return event


def _stored(summary: dict[str, Any], pii_values: dict[str, Any] | None) -> AuditEvent:
    return AuditEvent(payload_summary=summary, pii_values=pii_values)


def _kept(value: Any) -> AuditSlot:
    return AuditSlot(value=value, removed=False)


REMOVED = AuditSlot(value=None, removed=True)


def test_a_kept_personal_value_reads_back_as_written() -> None:
    event = _recorded(
        before={"name": "Amy", "email": "amy@example.com", "status": "active"},
        after={"name": "Amy Chen", "email": "amy.chen@example.com", "status": "inactive"},
    )

    view = summary_view(event)

    assert view == AuditSummaryView(
        changes={
            "email": AuditChangeView(_kept("amy@example.com"), _kept("amy.chen@example.com")),
            "name": AuditChangeView(_kept("Amy"), _kept("Amy Chen")),
            "status": AuditChangeView(_kept("active"), _kept("inactive")),
        },
        details={},
    )


def test_a_cell_that_never_had_a_value_is_empty_and_not_removed() -> None:
    event = _recorded(before={}, after={"name": "Amy", "email": "amy@example.com"})

    assert summary_view(event).changes["name"] == AuditChangeView(_kept(None), _kept("Amy"))

    event.pii_values = None
    view = summary_view(event)

    assert view.changes["name"] == AuditChangeView(_kept(None), REMOVED)
    assert view.changes["email"] == AuditChangeView(_kept(None), REMOVED)


def test_a_cleared_record_marks_only_its_personal_cells_removed() -> None:
    event = _recorded(
        before={"name": "Amy", "email": "amy@example.com", "status": "active"},
        after={"name": "Amy Chen", "email": "amy.chen@example.com", "status": "inactive"},
    )
    event.pii_values = None

    view = summary_view(event)

    assert view.changes == {
        "email": AuditChangeView(REMOVED, REMOVED),
        "name": AuditChangeView(REMOVED, REMOVED),
        "status": AuditChangeView(_kept("active"), _kept("inactive")),
    }


def test_details_read_back_kept_and_removed() -> None:
    event = _recorded(action="sample.signed", details={"signer": "Amy", "kind": "x"})

    assert summary_view(event).details == {"kind": _kept("x"), "signer": _kept("Amy")}

    event.pii_values = None

    assert summary_view(event).details == {"kind": _kept("x"), "signer": REMOVED}


def test_a_record_without_personal_data_reads_every_cell_as_kept() -> None:
    event = _stored(
        {"changes": {"is_active": {"from": True, "to": False}}, "details": {"note": None}},
        None,
    )

    view = summary_view(event)

    assert view.changes == {"is_active": AuditChangeView(_kept(True), _kept(False))}
    assert view.details == {"note": _kept(None)}


def test_the_view_cannot_be_changed() -> None:
    view = summary_view(_recorded(before={"name": "Amy"}, after={"name": "Amy Chen"}))

    with pytest.raises(TypeError):
        view.changes["name"] = AuditChangeView(REMOVED, REMOVED)  # type: ignore[index]
    with pytest.raises(AttributeError):
        view.changes["name"].before.removed = True  # type: ignore[misc]


def _marked(pii: Any, **summary: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "changes": {"email": {"from": None, "to": None}},
        "details": {},
        "pii": pii,
    }
    return base | summary


MARKS = {"changes": {"email": ["from", "to"]}, "details": []}
VALUES = {"changes": {"email": {"from": CANARY, "to": CANARY}}, "details": {}}


@pytest.mark.parametrize(
    ("summary", "pii_values", "reason"),
    [
        (
            _marked(MARKS),
            {"changes": {"email": {"from": CANARY}}, "details": {}},
            "missing_value",
        ),
        (
            _marked(MARKS),
            {"changes": {"email": {"from": CANARY, "to": CANARY}}, "details": {"x": CANARY}},
            "values_without_marks",
        ),
        (
            {"changes": {"email": {"from": None, "to": None}}, "details": {}},
            VALUES,
            "values_without_marks",
        ),
        (
            _marked(MARKS, changes={"email": {"from": CANARY, "to": None}}),
            VALUES,
            "marked_cell_not_null",
        ),
        (_marked({"changes": {"name": ["to"]}, "details": []}), VALUES, "malformed_summary"),
        (_marked({"changes": {"email": ["before"]}, "details": []}), VALUES, "malformed_summary"),
        (_marked({"changes": {}, "details": ["signer"]}), VALUES, "malformed_summary"),
        (_marked(["email"]), VALUES, "malformed_summary"),
        ({"changes": [CANARY], "details": {}}, None, "malformed_summary"),
        ({"changes": {"email": CANARY}, "details": {}}, None, "malformed_summary"),
        ({"changes": {}, "details": [CANARY]}, None, "malformed_summary"),
        (_marked(MARKS), {"changes": [CANARY], "details": {}}, "malformed_summary"),
    ],
    ids=[
        "marked-cell-missing-from-values",
        "value-without-a-mark",
        "values-on-a-record-without-marks",
        "marked-cell-still-holds-a-value",
        "mark-names-a-field-not-in-changes",
        "mark-names-an-unknown-slot",
        "mark-names-a-detail-not-in-details",
        "marks-are-not-an-object",
        "changes-are-not-an-object",
        "a-change-is-not-an-object",
        "details-are-not-an-object",
        "values-are-not-an-object",
    ],
)
def test_marks_and_values_that_do_not_match_are_refused_without_the_value(
    summary: dict[str, Any], pii_values: dict[str, Any] | None, reason: str
) -> None:
    with pytest.raises(AuditSummaryError) as caught:
        summary_view(_stored(summary, pii_values))

    assert caught.value.reason == reason
    assert str(caught.value) == f"audit summary unreadable: reason={reason}"
    assert CANARY not in str(caught.value)
    assert isinstance(caught.value, ValueError)
