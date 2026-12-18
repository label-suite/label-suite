"""Unit tests for the task workload source (submission-tables design D7; clarification Q6).

``TASK_WORKLOAD`` is ``RecordedWorkload``: open annotations come from the annotation work
tables, while the review numbers and the three review pools stay zero until the review
tables land. Asking for no memberships, or for the review pools, reads nothing, so a
session that refuses every call is enough here; the counts themselves are integration
tests.
"""

import uuid
from typing import NoReturn, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service.workload import (
    TASK_WORKLOAD,
    RecordedWorkload,
    ReviewPools,
    TaskWorkloadReader,
)


class NoQueries:
    """A session stand-in that fails on any use."""

    def __getattr__(self, name: str) -> NoReturn:
        raise AssertionError(f"the session was used: {name}")


NO_SESSION = cast(AsyncSession, NoQueries())


def test_the_shipped_source_reads_the_recorded_work() -> None:
    assert isinstance(TASK_WORKLOAD, RecordedWorkload)
    assert isinstance(TASK_WORKLOAD, TaskWorkloadReader)


async def test_no_members_read_nothing() -> None:
    work = await RecordedWorkload().open_work(NO_SESSION, uuid.uuid4(), [])

    assert dict(work) == {}


async def test_every_review_pool_is_empty_without_reading() -> None:
    pools = await RecordedWorkload().review_pools(NO_SESSION, uuid.uuid4())

    assert pools == ReviewPools(unassigned_reviews=0, disputes_pending=0, exceptions_pending=0)
