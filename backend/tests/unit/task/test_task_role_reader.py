"""Unit tests for how ``TaskRoleReader`` treats a database failure (design D4).

A read that fails is not "no role": both methods let the driver's error through untouched,
so the request fails with ``5xx`` instead of reporting the task as closed. Covers the
membership half of spec ``permission-authorization`` "讀不到成員身分或矩陣時請求失敗而不是回報
為否". The session is a stand-in whose ``execute`` raises; no database is needed.
"""

import uuid
from typing import Any, cast

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service import TaskRoleReader

FAILURE = OperationalError("SELECT task_role", {}, Exception("connection lost"))


class FailingSession:
    """A session whose every ``execute`` raises the same ``OperationalError``."""

    def __init__(self) -> None:
        self.calls = 0

    async def execute(self, *_: Any, **__: Any) -> Any:
        self.calls += 1
        raise FAILURE


def _session(fake: FailingSession) -> AsyncSession:
    return cast(AsyncSession, fake)


async def test_a_failed_read_of_one_task_propagates_unchanged() -> None:
    """Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否 (membership, one task)."""
    fake = FailingSession()

    with pytest.raises(OperationalError) as raised:
        await TaskRoleReader().active_roles(_session(fake), uuid.uuid4(), uuid.uuid4())

    assert raised.value is FAILURE
    assert fake.calls == 1


@pytest.mark.parametrize("count", [1, 3])
async def test_a_failed_read_of_a_batch_propagates_unchanged(count: int) -> None:
    """Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否 (membership, a batch)."""
    fake = FailingSession()
    task_ids = [uuid.uuid4() for _ in range(count)]

    with pytest.raises(OperationalError) as raised:
        await TaskRoleReader().active_roles_by_task(_session(fake), task_ids, uuid.uuid4())

    assert raised.value is FAILURE
    assert fake.calls == 1
