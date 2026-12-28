"""Who also reviews or leads a task cannot change what he submitted (spec annotation-submission
"也負責審核或管理的人送出就定了", "不能再改的回應不說別人的事"; design D3).

Which roles count is in ``tests/unit/task/test_answer_lock.py``; here they are rows of a real task.
"""

import re
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import MembershipStatus, TaskMembership
from tests.factories.tasks import add_membership
from tests.support.annotation_list import SENT, member_of, set_task
from tests.support.annotation_work import WorkRun, add_record
from tests.support.annotation_writes import (
    ACTIONS,
    Action,
    Desk,
    add_desk,
    add_second_slot,
    label,
    served_at,
    stored,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.workspace_answers import plain

pytestmark = pytest.mark.integration

SUBMITTED = datetime(2026, 12, 22, 2, 0, tzinfo=UTC)
BEFORE, AFTER = SUBMITTED - timedelta(hours=1), SUBMITTED + timedelta(hours=1)
FINAL = "ANNOTATION_SUBMISSION_FINAL"


async def _give(
    desk: Desk, role: TaskRole, status: MembershipStatus = "active", at: datetime = BEFORE
) -> None:
    """Give the annotator another role in the task, whose status last changed at ``at``."""
    db = desk.db
    user_id = await user_id_of(db, "caller@example.com")
    member = await add_membership(
        db,
        task_id=desk.mine.task.id,
        user_id=user_id,
        task_role=role,
        membership_status=status,
    )
    await db.execute(
        update(TaskMembership).where(TaskMembership.id == member.id).values(updated_at=at)
    )
    await db.commit()


async def _submitted(app: FastAPI, desk: Desk) -> dict[str, object]:
    with served_at(app, lambda: SUBMITTED):
        return await desk.wrote("submission", label())


async def _reviewer(desk: Desk) -> None:
    await _give(desk, "reviewer")


async def _leader(desk: Desk) -> None:
    await _give(desk, "project_leader")


async def _reviewer_from_now_on(desk: Desk) -> None:
    await _give(desk, "reviewer", at=AFTER)


async def _reviewer_until_after(desk: Desk) -> None:
    await _give(desk, "reviewer", "disabled", AFTER)


async def _leader_until_after(desk: Desk) -> None:
    await _give(desk, "project_leader", "removed", AFTER)


@pytest.mark.parametrize("action", ACTIONS)
@pytest.mark.parametrize(
    "other",
    [_reviewer, _leader, _reviewer_from_now_on, _reviewer_until_after, _leader_until_after],
)
async def test_a_submitted_answer_stays_what_it_is(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    other: Callable[[Desk], Awaitable[None]],
    action: Action,
) -> None:
    """[04-02-S414] Scenario: 也負責審核或管理的人改不了已送出的答案, (1) and (3) to (5).

    An old revision is told the same, so nobody is sent to load a newer version and try again.
    """
    desk = await add_desk(client, account_db)
    unread = await desk.revision()
    await _submitted(app, desk)
    await other(desk)
    before = await stored(account_db)

    for revision in (None, unread):
        refused = await desk.send(action, label("neutral"), revision=revision)
        body = assert_status(refused, 409, FINAL)
        assert (body["data"], body["errors"]) == (None, None)
        assert "review" not in refused.text.lower()
    assert await stored(account_db) == before
    assert [event.action for event in await desk.events()] == ["submitted"]


async def test_the_same_answer_again_is_still_taken(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 也負責審核或管理的人改不了已送出的答案, (2): the response was lost."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    unread = await desk.revision()
    await _give(desk, "reviewer")
    first = await _submitted(app, desk)
    before = await stored(account_db)

    again = await desk.wrote("submission", label(), revision=unread)

    assert again == first
    assert again["nextItemId"] == str(desk.items[1])
    assert await stored(account_db) == before


async def test_a_draft_can_be_changed_until_it_is_submitted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await add_desk(client, account_db)
    await _give(desk, "reviewer")

    await desk.wrote("draft", label())
    await desk.wrote("draft", label("neutral"))
    await desk.wrote("submission", label("negative"))

    assert_status(await desk.send("submission", label()), 409, FINAL)


@pytest.mark.parametrize(
    ("status", "at"), [("disabled", BEFORE), ("removed", BEFORE), ("invited", AFTER)]
)
async def test_a_role_that_was_over_or_never_began_does_not_count(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    status: MembershipStatus,
    at: datetime,
) -> None:
    desk = await add_desk(client, account_db)
    await _submitted(app, desk)
    await _give(desk, "reviewer", status, at)

    assert (await desk.wrote("submission", label("neutral")))["status"] == "submitted"


async def test_a_role_disabled_before_and_removed_after_counts(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 先停用後移除的誤差: the row only has the time of the removal."""
    desk = await add_desk(client, account_db)
    await _give(desk, "reviewer", "disabled", BEFORE)
    await _submitted(app, desk)
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.task_role == "reviewer")
        .where(TaskMembership.membership_status == "disabled")
        .values(membership_status="removed", updated_at=AFTER)
    )
    await account_db.commit()

    assert_status(await desk.send("submission", label("neutral")), 409, FINAL)


@pytest.mark.parametrize("action", ACTIONS)
async def test_a_round_that_is_over_is_told_first(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    desk = await add_desk(client, account_db)
    await _submitted(app, desk)
    await _give(desk, "reviewer")
    await set_task(account_db, desk.mine.task.id, status="waiting_iaa_confirmation")

    refused = await desk.send(action, label("neutral"))

    assert_status(refused, 409, "ANNOTATION_ROUND_CLOSED")


async def _told(app: FastAPI, desk: Desk) -> list[str]:
    """Return everything the annotator hears about a submitted item, with nothing left out."""
    await _submitted(app, desk)
    question = await desk.mine.ask(f"annotation-workspace-items/{desk.items[0]}")
    refused = [await desk.send(action, label("neutral")) for action in ACTIONS]
    masked = [plain(each, desk.mine.task.id) for each in (question, *refused)]
    return [re.sub(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", "-", each) for each in masked]


async def test_whether_anybody_else_answered_makes_no_difference(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 有沒有別人的答案都一樣."""
    alone = await add_desk(client, account_db)
    await _give(alone, "reviewer")
    usual = await _told(app, alone)

    crowded = await add_desk(client, account_db, email="second@example.com")
    task_id = crowded.mine.task.id
    member = await add_membership(
        account_db,
        task_id=task_id,
        user_id=await user_id_of(account_db, "second@example.com"),
        task_role="reviewer",
    )
    assert member.id
    await sign_in(client, account_db, "other@example.com", Role(task_id, "annotator"))
    other = await member_of(account_db, task_id, "other@example.com")
    second = await add_second_slot(account_db, crowded.round.slots[0], other)
    work = WorkRun(task_id, crowded.round.cycle_id, crowded.round.run_id)
    await add_record(account_db, work, second, other, SENT, answer="CANARY-other")
    told = await _told(app, crowded)

    assert told == usual
    assert [each[:3] for each in told] == ["200", "409", "409"]
    assert "CANARY" not in "".join(told)
