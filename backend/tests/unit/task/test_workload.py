"""Unit tests for the task workload source (task-members-settings design D8).

Until the annotation and review tables exist, ``TASK_WORKLOAD`` is ``NoWorkRecorded``:
every member has no open annotations and no pending or completed reviews, and every
review pool is empty, for any task. It reads nothing, so no database is needed.
"""

import uuid
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service.workload import (
    TASK_WORKLOAD,
    NoWorkRecorded,
    OpenWork,
    ReviewPools,
    TaskWorkloadReader,
)

NO_SESSION = cast(AsyncSession, object())


def test_the_shipped_source_records_no_work() -> None:
    assert isinstance(TASK_WORKLOAD, NoWorkRecorded)
    assert isinstance(TASK_WORKLOAD, TaskWorkloadReader)


async def test_every_member_has_no_open_work() -> None:
    members = [uuid.uuid4(), uuid.uuid4(), uuid.uuid4()]

    work = await NoWorkRecorded().open_work(NO_SESSION, uuid.uuid4(), members)

    assert dict(work) == {
        member: OpenWork(open_annotations=0, pending_reviews=0, completed_reviews=0)
        for member in members
    }


async def test_no_members_have_no_work() -> None:
    assert dict(await NoWorkRecorded().open_work(NO_SESSION, uuid.uuid4(), [])) == {}


async def test_every_review_pool_is_empty() -> None:
    pools = await NoWorkRecorded().review_pools(NO_SESSION, uuid.uuid4())

    assert pools == ReviewPools(unassigned_reviews=0, disputes_pending=0, exceptions_pending=0)
