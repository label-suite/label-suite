"""Unit tests for how ``TaskArchiveService`` owns its transaction (system-design T1; B4).

The service commits the conditional archive itself; when the commit fails it rolls back
and lets the driver's error through unchanged, so the request fails with ``500`` and the
task stays as it was. The session and the repository are stand-ins; no database is needed.
"""

import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.modules.task.repository import TaskMemberWriteRepository, TaskRepository
from app.modules.task.service import TaskArchiveService, TaskRoleReader

FAILURE = OperationalError("COMMIT", {}, Exception("connection lost"))
NOW = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)


class FailingCommitSession:
    """A session whose ``commit`` raises; it records the calls it gets."""

    def __init__(self) -> None:
        self.calls: list[str] = []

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


async def test_a_failed_commit_rolls_back_and_propagates_unchanged() -> None:
    session = FailingCommitSession()
    tasks = ArchivingTasks()
    locks = HeldLock()
    service = TaskArchiveService(
        cast(AsyncSession, session),
        roles=TaskRoleReader(),
        tasks=cast(TaskRepository, tasks),
        locks=cast(TaskMemberWriteRepository, locks),
    )
    leader = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user")
    task_id = uuid.uuid4()

    with pytest.raises(OperationalError) as raised:
        await service.archive(leader, task_id, NOW)

    assert raised.value is FAILURE
    assert locks.asked == [(task_id, leader.user_id)]
    assert tasks.archived == [task_id]
    assert session.calls == ["commit", "rollback"]
