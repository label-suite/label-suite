"""What a refused write says and leaves: nothing (spec annotation-submission; api-contract §錯誤).

It covers "只有自己目前的那一筆寫得進去", "較舊的版本不覆寫" and what the two requirements
on writing all or nothing and on telling everything at once refuse.

Every refusal compares each table a write can touch with what it was before.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_revision import encode
from app.modules.task.models import Task, TaskMembership
from tests.support.annotation_list import exclude_slot, set_task
from tests.support.annotation_work import WHEN
from tests.support.annotation_workspace import hand_over
from tests.support.annotation_writes import (
    ACTIONS,
    NOBODYS,
    Action,
    Desk,
    add_desk,
    label,
    output,
    send_write,
    stored,
    write_body,
)
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

each_action = pytest.mark.parametrize("action", ACTIONS)
WRONG = output("single_label", {"paths": [["CANARY-label"]]})


def _said(response: httpx.Response) -> tuple[Any, list[str]]:
    """Return what two refusals have to have in common: all but when and which request."""
    body = response.json()
    del body["traceId"], body["timestamp"]
    return body, sorted(response.headers)


type Spoil = Callable[[Desk, AsyncSession], Awaitable[None]]


async def _taken_over(desk: Desk, db: AsyncSession) -> None:
    await hand_over(db, desk.round.slots[0], None)


async def _excluded(desk: Desk, db: AsyncSession) -> None:
    await exclude_slot(db, desk.round.slots[0])


async def _new_round(desk: Desk, db: AsyncSession) -> None:
    await add_trial_round(db, desk.mine.task.id, holders=[desk.mine.member])


async def _back_to_draft(desk: Desk, db: AsyncSession) -> None:
    await close_current_cycle(db, desk.mine.task.id)


async def _role_removed(desk: Desk, db: AsyncSession) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == desk.mine.member)
        .values(membership_status="removed")
    )
    await db.commit()


async def _archived(desk: Desk, db: AsyncSession) -> None:
    creator = (await db.get_one(Task, desk.mine.task.id)).created_by_user_id
    await set_task(db, desk.mine.task.id, archived_at=WHEN, archived_by_user_id=creator)


async def _nothing(_desk: Desk, _db: AsyncSession) -> None:
    pass


@each_action
@pytest.mark.parametrize(
    ("spoil", "item"),
    [
        pytest.param(_nothing, str(uuid.UUID(int=1317)), id="does not exist"),
        pytest.param(_nothing, "CANARY-item", id="is no id"),
        pytest.param(_taken_over, None, id="taken over"),
        pytest.param(_excluded, None, id="excluded"),
        pytest.param(_new_round, None, id="another round"),
        pytest.param(_back_to_draft, None, id="back to draft"),
        pytest.param(_role_removed, None, id="role removed"),
        pytest.param(_archived, None, id="task archived"),
    ],
)
async def test_whatever_is_not_the_callers_now_is_the_same_not_found(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    action: Action,
    spoil: Spoil,
    item: str | None,
) -> None:
    """Scenario: 不能寫的都是同一個找不到. The content is wrong too, and nobody is told."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    revision = await desk.revision()
    await spoil(desk, account_db)
    before = await stored(account_db)
    body = write_body([WRONG], revision)

    refused = await send_write(
        desk.mine.browser, desk.mine.task.id, item or desk.items[0], action, body
    )
    unknown = await send_write(
        desk.mine.browser, desk.mine.task.id, uuid.UUID(int=7), action, write_body([label()])
    )

    assert_status(refused, 404, "NOT_FOUND")
    assert _said(refused) == _said(unknown)
    assert await stored(account_db) == before


@each_action
async def test_somebody_elses_item_and_revision_are_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    desk = await add_desk(client, account_db, texts=["one", "two"])
    await hand_over(account_db, desk.round.slots[1], None)
    before = await stored(account_db)

    theirs = await desk.revision(1)
    refused = [
        await desk.send(action, label(), number=1),
        await desk.send(action, label(), revision=NOBODYS),
        await desk.send(action, label(), revision=theirs),
    ]

    refused += [await desk.send(action, WRONG, revision=each) for each in (NOBODYS, theirs)]
    for response in refused:
        assert_status(response, 404, "NOT_FOUND")
        assert _said(response) == _said(refused[0])
    assert await stored(account_db) == before


@each_action
async def test_a_revision_of_the_cycle_before_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 上一輪的記號在新的一輪: the same item, given to the same person again."""
    desk = await add_desk(client, account_db)
    old = await desk.revision()
    await close_current_cycle(account_db, desk.mine.task.id)
    await set_task(account_db, desk.mine.task.id, status="dry_run_in_progress")
    again = await add_trial_round(account_db, desk.mine.task.id, holders=[desk.mine.member])
    now = Desk(desk.mine, again, account_db)
    before = await stored(account_db)

    refused = await now.send(action, label(), revision=old)

    assert_status(refused, 404, "NOT_FOUND")
    assert await stored(account_db) == before
    assert (await now.wrote(action, label()))["revision"] != old


@each_action
@pytest.mark.parametrize("status", ["waiting_iaa_confirmation", "official_run_in_progress"])
async def test_a_round_that_is_over_takes_no_answer(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action, status: str
) -> None:
    """Scenario: 這一輪已經結束."""
    desk = await add_desk(client, account_db)
    await set_task(account_db, desk.mine.task.id, status=status)
    before = await stored(account_db)

    refused = await desk.send(action, label())

    assert_status(refused, 409, "ANNOTATION_ROUND_CLOSED")
    assert await stored(account_db) == before


async def test_the_same_submission_after_the_round_is_over_is_what_it_was(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The answer may have been lost with the last submission of the round."""
    desk = await add_desk(client, account_db)
    first = await desk.wrote("submission", label())
    await set_task(account_db, desk.mine.task.id, status="waiting_iaa_confirmation")
    before = await stored(account_db)

    assert await desk.wrote("submission", label()) == first
    assert_status(await desk.send("submission", label("neutral")), 409, "ANNOTATION_ROUND_CLOSED")
    assert await stored(account_db) == before


@pytest.mark.parametrize("name", ["positive", "neutral"])
async def test_a_submitted_answer_is_no_draft_again(
    client: httpx.AsyncClient, account_db: AsyncSession, name: str
) -> None:
    """Scenario: 已送出的不能再存成草稿, with the same and with another content."""
    desk = await add_desk(client, account_db)
    unread = await desk.revision()
    await desk.wrote("submission", label())
    before = await stored(account_db)

    for revision in (None, unread):
        refused = await desk.send("draft", label(name), revision=revision)
        assert_status(refused, 409, "ANNOTATION_ALREADY_SUBMITTED")
    assert await stored(account_db) == before


@pytest.mark.parametrize(
    ("first", "action"),
    [("draft", "draft"), ("draft", "submission"), ("submission", "submission")],
)
async def test_an_older_version_never_overwrites_a_newer_one(
    client: httpx.AsyncClient, account_db: AsyncSession, first: Action, action: Action
) -> None:
    desk = await add_desk(client, account_db)
    unread = await desk.revision()
    await desk.wrote(first, label())
    before = await stored(account_db)

    refused = await desk.send(action, label("neutral"), revision=unread)

    assert_status(refused, 409, "ANNOTATION_VERSION_CONFLICT")
    assert "positive" not in refused.text
    assert await stored(account_db) == before


@each_action
async def test_a_revision_of_an_abandoned_draft_is_out_of_date(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """The slot was taken back and given to the same person again: it starts blank."""
    desk = await add_desk(client, account_db)
    old = (await desk.wrote("draft", label()))["revision"]
    await hand_over(account_db, desk.round.slots[0], None)
    await hand_over(account_db, desk.round.slots[0], desk.mine.member)
    before = await stored(account_db)

    refused = await desk.send(action, label(), revision=old)

    assert_status(refused, 409, "ANNOTATION_VERSION_CONFLICT")
    assert await stored(account_db) == before
    assert await desk.revision() == encode(desk.round.slots[0], None, 0)
    assert (await desk.wrote(action, label()))["revision"] != old


@each_action
@pytest.mark.parametrize("first", [True, False], ids=["the first answer", "a changed one"])
async def test_a_write_that_fails_anywhere_leaves_nothing(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, action: Action, first: bool
) -> None:
    """Scenario: 拒絕什麼都不留: each statement that writes fails once, and so does the commit."""
    engine = app.state.engine.sync_engine
    desk = await add_desk(client, account_db, texts=["one", "two"])
    if not first:
        await desk.wrote("draft", label("neutral"))
        await desk.wrote("draft", label("neutral"), number=1)
    before = await stored(account_db)
    revision = await desk.revision(1)

    with writes_of(engine) as writes:
        await desk.wrote(action, label())
    after = await stored(account_db)
    reviews = ["annotation_review_unit"] * 2 if action == "submission" else []
    assert writes == [
        "task_membership",
        "annotation_record",
        "annotation_history_event",
        *reviews,
    ]
    assert before != after

    for number in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=number) as reached:
            refused = await desk.send(action, label(), number=1, revision=revision)
        assert reached == writes[:number]
        assert_status(refused, 500, "INTERNAL_ERROR")
        assert await stored(account_db) == after
    with failing_commit(engine):
        lost = await desk.send(action, label(), number=1, revision=revision)
    assert_status(lost, 500, "INTERNAL_ERROR")
    assert await stored(account_db) == after

    await desk.wrote(action, label(), number=1, revision=revision)
