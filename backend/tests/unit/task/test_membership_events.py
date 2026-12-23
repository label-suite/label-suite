"""Unit tests for ``MemberEventWriter`` (spec task-members "成員異動各寫一筆稽核事件"; design D4).

The writer turns one member change into one entry of the shared audit log. It adds the row to
the session and nothing more, so the caller's commit or rollback decides over both.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, cast, get_args

import pytest
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.audit import AuditActor, AuditEntry, AuditEntryError, AuditEvent, AuditRecorder
from app.core.auth import Principal, SystemRole
from app.modules.task.service.membership_events import MemberAction, MemberEventWriter

NOW = datetime(2026, 12, 24, 8, 0, tzinfo=UTC)


class AddOnlySession:
    """A session that only takes new rows; anything else a writer tried would fail."""

    def __init__(self) -> None:
        self.added: list[AuditEvent] = []

    def add(self, row: AuditEvent) -> None:
        self.added.append(row)


class RefusingRecorder(AuditRecorder):
    """Refuses every entry, as a registration mismatch would."""

    def record(self, session: Any, entry: AuditEntry) -> AuditEvent | None:
        raise AuditEntryError("unregistered_action", entry.action)


def _principal(role: SystemRole = "user") -> Principal:
    return Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role=role)


@pytest.mark.parametrize("action", get_args(MemberAction))
@pytest.mark.parametrize("role", ["user", "super_admin"])
def test_a_member_change_becomes_one_record(action: MemberAction, role: SystemRole) -> None:
    session = AddOnlySession()
    principal = _principal(role)
    task_id, membership_id, user_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

    MemberEventWriter(cast(AsyncSession, session)).record(
        action,
        principal,
        task_id=task_id,
        membership_id=membership_id,
        user_id=user_id,
        task_role="reviewer",
        now=NOW,
    )

    (event,) = session.added
    assert (event.action, event.task_id) == (action, task_id)
    assert (event.target_type, event.target_id) == ("task_membership", str(membership_id))
    assert (event.actor_user_id, event.actor_role) == (principal.user_id, role)
    assert event.payload_summary == {
        "changes": {},
        "details": {"user_id": str(user_id), "task_role": "reviewer"},
    }
    assert event.pii_values is None
    assert event.occurred_at == NOW


def _record(writer: MemberEventWriter, now: datetime = NOW) -> None:
    writer.record(
        "member.removed",
        _principal(),
        task_id=uuid.uuid4(),
        membership_id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        task_role="annotator",
        now=now,
    )


def test_each_record_carries_the_time_of_its_own_change() -> None:
    session = AddOnlySession()
    writer = MemberEventWriter(cast(AsyncSession, session))
    later = NOW + timedelta(minutes=5)

    _record(writer)
    _record(writer, later)

    assert [event.occurred_at for event in session.added] == [NOW, later]


def test_a_refused_entry_is_passed_on_unchanged() -> None:
    session = AddOnlySession()
    writer = MemberEventWriter(cast(AsyncSession, session), recorder=RefusingRecorder())

    with pytest.raises(AuditEntryError) as caught:
        _record(writer)

    assert (caught.value.reason, caught.value.action) == ("unregistered_action", "member.removed")
    assert session.added == []


@pytest.mark.parametrize("field", ["name", "email", "reason"])
def test_a_member_action_accepts_no_name_email_or_reason(field: str) -> None:
    entry = AuditEntry(
        action="member.added",
        target_type="task_membership",
        target_id=str(uuid.uuid4()),
        actor=AuditActor.user(uuid.uuid4(), "user"),
        task_id=uuid.uuid4(),
        details={field: "CANARY-person@example.com"},
    )

    with pytest.raises(AuditEntryError) as caught:
        AuditRecorder().record(Session(), entry)

    assert (caught.value.reason, caught.value.field) == ("unknown_field", field)
    assert "CANARY" not in str(caught.value)
