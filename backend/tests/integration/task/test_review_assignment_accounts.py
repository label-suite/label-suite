"""Reviewers whose platform account is gone get nothing new (spec review-assignment "平台帳號停用或
刪除的審核員不接新的"; clarification Q2).

They stay active in the task and keep what they have until a project leader disables or removes
them there.
"""

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import TaskMembership
from tests.support.publications import close_account
from tests.support.review_floor import Floor, add_floor

pytestmark = pytest.mark.integration

JIA, YI = range(2)


async def _floor(client: httpx.AsyncClient, db: AsyncSession, *, deleted: bool = False) -> Floor:
    """Return the board of both scenarios: JIA, whose account is gone, has 1, YI has 2."""
    floor = await add_floor(client, db, reviewers=2, pending=[JIA, YI, YI], slots=2)
    await close_account(db, floor.reviewers[JIA], deleted=deleted)
    return floor


async def _open_account(floor: Floor) -> None:
    owner = select(TaskMembership.user_id).where(TaskMembership.id == floor.reviewers[JIA])
    await floor.db.execute(
        update(User).where(User.id == owner.scalar_subquery()).values(is_active=True)
    )
    await floor.db.commit()


async def test_a_disabled_account_gets_nothing_new_and_keeps_what_it_has(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S426] Scenario: 平台帳號停用的審核員不接新的, (1)."""
    floor = await _floor(client, account_db)

    await floor.submit(0)

    assert await floor.given(*floor.prepared, floor.slots[0]) == [JIA, YI, YI, YI]


async def test_what_waited_is_assigned_with_the_next_submission_after_the_account_is_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S426] Scenario: 平台帳號停用的審核員不接新的, (2) and (3)."""
    floor = await _floor(client, account_db)
    await close_account(account_db, floor.reviewers[YI])

    await floor.submit(0)
    assert await floor.given(floor.slots[0]) == [None]
    await _open_account(floor)
    assert await floor.given(floor.slots[0]) == [None]

    await floor.submit(1)
    assert await floor.given(*floor.slots) == [JIA, JIA]


@pytest.mark.parametrize("deleted", [False, True], ids=["disabled", "deleted"])
async def test_leaving_the_task_hands_over_what_the_account_had(
    client: httpx.AsyncClient, account_db: AsyncSession, deleted: bool
) -> None:
    """[04-02-S426] (4) and [04-02-S427] Scenario: 平台帳號刪除的審核員不接新的."""
    floor = await _floor(client, account_db, deleted=deleted)
    if deleted:
        await floor.submit(0)
        assert await floor.given(floor.prepared[0], floor.slots[0]) == [JIA, YI]

    jia = floor.reviewers[JIA]
    sent = await (floor.remove(jia) if deleted else floor.set_status(jia, "disabled"))

    assert sent.is_success, sent.text
    assert await floor.given(floor.prepared[0]) == [YI]
