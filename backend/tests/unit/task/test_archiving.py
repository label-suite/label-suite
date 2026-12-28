"""Unit tests for how ``TaskArchiveService`` owns its transaction (system-design T1; B4).

The service commits the conditional archive and its audit record itself; when the record is
refused or the commit fails it rolls back and lets the error through unchanged, so the
request fails with ``500`` and the task stays as it was. The session and the repository are
stand-ins; no database is needed.
"""

import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEntryError, AuditEvent, AuditRecorder
from app.core.auth import Principal
from app.modules.task.repository import TaskMemberWriteRepository, TaskRepository
from app.modules.task.service import TaskArchiveService, TaskRoleReader
from tests.support.failing_writes import RefusingRecorder

FAILURE = OperationalError("COMMIT", {}, Exception("connection lost"))
NOW = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)


class FailingCommitSession:
    """A session whose ``commit`` raises; it records the calls and the rows it gets."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.added: list[AuditEvent] = []

    def add(self, row: AuditEvent) -> None:
        self.added.append(row)

    async def commit(self) -> None:
        self.calls.append("commit")
        raise FAILURE

    async def rollback(self) -> None:
        self.calls.append("rollback")


class ArchivingTasks:
    """A repository whose conditional archive always updates one row, in memory."""

    def __init__(self) -> None:
        self.archived: list[uuid.UUID] = []

    async def archive_draft(self, task_id: uuid.UUID, *_: Any, **__: Any) -> bool:
        self.archived.append(task_id)
        return True


class HeldLock:
    """A lock that is always free; it records for whom it was asked."""

    def __init__(self) -> None:
        self.asked: list[tuple[uuid.UUID, uuid.UUID | None]] = []

    async def lock_task(self, task_id: uuid.UUID, leader: uuid.UUID | None, _now: datetime) -> bool:
        self.asked.append((task_id, leader))
        return True


LEADER = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user")


def _service(
    session: FailingCommitSession,
    tasks: ArchivingTasks,
    locks: HeldLock,
    recorder: AuditRecorder | None = None,
) -> TaskArchiveService:
    return TaskArchiveService(
        cast(AsyncSession, session),
        roles=TaskRoleReader(),
        tasks=cast(TaskRepository, tasks),
        locks=cast(TaskMemberWriteRepository, locks),
        recorder=recorder,
    )


async def test_a_failed_commit_rolls_back_and_propagates_unchanged() -> None:
    session = FailingCommitSession()
    tasks = ArchivingTasks()
    locks = HeldLock()
    task_id = uuid.uuid4()

    with pytest.raises(OperationalError) as raised:
        await _service(session, tasks, locks).archive(LEADER, task_id, NOW)

    assert raised.value is FAILURE
    assert locks.asked == [(task_id, LEADER.user_id)]
    assert tasks.archived == [task_id]
    assert [(event.action, event.occurred_at) for event in session.added] == [
        ("task.archived", NOW)
    ]
    assert session.calls == ["commit", "rollback"]


async def test_a_refused_audit_record_rolls_back_before_any_commit() -> None:
    session = FailingCommitSession()
    tasks = ArchivingTasks()
    task_id = uuid.uuid4()

    with pytest.raises(AuditEntryError) as raised:
        await _service(session, tasks, HeldLock(), RefusingRecorder()).archive(LEADER, task_id, NOW)

    assert raised.value.action == "task.archived"
    assert tasks.archived == [task_id]
    assert session.calls == ["rollback"]
