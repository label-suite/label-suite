"""Writes of an answer that overlap with each other and with a change of a role (spec
annotation-submission; design D2, D3).

On PostgreSQL every pair is two real connections, each order made by stopping the first one inside
its transaction. What takes an item away is in ``test_annotation_writes_race_items.py``. The locks
themselves, and what is asked before and after them, are read from the statements of one write.
"""

import asyncio
import uuid
from datetime import datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, insert, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.permissions import TaskRole
from app.modules.task.models import TaskMembership, TaskReviewerRosterMember
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import (
    ACTIONS,
    Action,
    Desk,
    add_desk,
    is_next_search,
    label,
    served_at,
)
from tests.support.leak_scan import sent_statements
from tests.support.overlap import in_order
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_lock import WAIT_SECONDS, held_task, touch, until_one_waits
from tests.support.task_members import json_request, membership_path, memberships_path, status_path

pytestmark = pytest.mark.integration

EVENT = "INSERT INTO annotation_history_event"
"""What a write sends last but one: by then it holds every lock and has written its answer."""
AUDIT = "INSERT INTO audit_events"
"""What a member change sends after it has changed the row."""
FINAL = "ANNOTATION_SUBMISSION_FINAL"


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _actions(desk: Desk) -> list[str]:
    return [event.action for event in await desk.events()]


# --- 鎖了什麼、依什麼順序 ---------------------------------------------------------------


async def test_no_write_locks_the_task(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Annotators of one task would wait for each other."""
    desk = await add_desk(client, account_db)

    with sent_statements(app.state.engine.sync_engine) as sent:
        await desk.wrote("draft", label())
        await desk.wrote("submission", label())

    statements = [" ".join(statement.split()) for statement in sent]
    locking = [each for each in statements if "FOR UPDATE" in each or "FOR NO KEY" in each]
    assert not [each for each in statements if each.startswith("UPDATE task ")]
    assert not [each for each in locking if "FROM task " in each]
    if account_db.get_bind().dialect.name != "sqlite":
        # Only the submission locks the run, for its review, and nothing after it but the unit.
        assert ["FROM task_run" in each for each in locking].count(True) == 1
        assert "FROM task_run" in locking[-1] and "FOR NO KEY" in locking[-1]


async def test_a_write_locks_the_other_roles_then_reads_the_clock_then_locks_the_slot(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The order of design D2 and D3, which whoever locks the same rows has to keep as well.

    A role that ended while the write waited for it would else be dated after the answer.
    """
    desk = await add_desk(client, account_db)
    read_at: list[int] = []

    with sent_statements(app.state.engine.sync_engine) as sent:

        def clock() -> datetime:
            read_at.append(len(sent))
            return utc_now()

        with served_at(app, clock):
            await desk.wrote("submission", label())

    [touched] = [n for n, each in enumerate(sent) if each.startswith("UPDATE task_membership ")]
    after = list(enumerate(sent))[touched + 1 :]
    [roles] = [n for n, each in after if each.startswith("SELECT task_membership.membership_st")]
    slot = min(n for n, each in after if each.startswith("SELECT task_annotation_assignment.id"))
    # A reading at ``n`` came after the first ``n`` statements.
    assert roles < read_at[-1] <= slot


async def test_the_next_item_is_looked_for_after_the_commit(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It can take a second in a long list, and nobody else may have to wait for it (D6)."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    engine, commits = app.state.engine.sync_engine, []

    with sent_statements(engine) as sent:

        def commit(_conn: object) -> None:
            commits.append(len(sent))

        event.listen(engine, "commit", commit)
        try:
            await desk.wrote("submission", label())
        finally:
            event.remove(engine, "commit", commit)

    [written] = [n for n, each in enumerate(sent) if "INSERT INTO annotation_history_event" in each]
    searches = [n for n, each in enumerate(sent) if is_next_search(each)]
    assert searches
    assert any(written < commit_at <= min(searches) for commit_at in commits)


# --- 同一個人的兩個分頁 -----------------------------------------------------------------


@pytest.mark.parametrize("action", ACTIONS)
@pytest.mark.parametrize("begun", [False, True], ids=["nothing stored", "a draft stored"])
async def test_two_windows_with_different_answers_store_one(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    action: Action,
    begun: bool,
) -> None:
    """Scenario: 兩條連線送不同的內容."""
    desk = await add_desk(client, account_db)
    if begun:
        await desk.wrote("draft", label("negative"))
    revision, earlier = await desk.revision(), len(await desk.events())

    first, second = await in_order(
        engine,
        desk.send(action, label("positive"), revision=revision),
        desk.send(action, label("neutral"), revision=revision),
        stop_before=EVENT,
    )

    stored = ok_data(first)
    assert_status(second, 409, "ANNOTATION_VERSION_CONFLICT")
    [record] = await desk.records()
    assert record.answer_payload["outputs"][0]["value"] == {"paths": [["positive"]]}
    assert stored["revision"] == await desk.revision()
    assert len(await desk.events()) == earlier + 1


@pytest.mark.parametrize("action", ACTIONS)
async def test_two_windows_with_the_same_answer_write_it_once(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, action: Action
) -> None:
    """Scenario: 重送只有一筆已送出, both at the same time."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    revision = await desk.revision()

    first, second = await in_order(
        engine,
        desk.send(action, label(), revision=revision),
        desk.send(action, label(), revision=revision),
        stop_before=EVENT,
    )

    assert ok_data(first) == ok_data(second)
    assert len(await desk.events()) == len(await desk.records()) == 1


async def test_many_windows_at_once_store_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Nobody decides the order here; whatever it is, one is stored and the others conflict."""
    desk = await add_desk(client, account_db)
    revision = await desk.revision()
    names = ["positive", "neutral", "negative"]

    async with asyncio.timeout(3 * WAIT_SECONDS):
        told = await asyncio.gather(
            *(desk.send("submission", label(name), revision=revision) for name in names)
        )

    assert sorted(each.status_code for each in told) == [200, 409, 409]
    [record] = await desk.records()
    winner = names[[each.status_code for each in told].index(200)]
    assert record.answer_payload["outputs"][0]["value"] == {"paths": [[winner]]}
    assert await _actions(desk) == ["submitted"]


# --- 角色改變與送出 ---------------------------------------------------------------------


async def _role(desk: Desk, role: TaskRole = "reviewer") -> uuid.UUID:
    """Give the annotator another active role and return the membership."""
    member = await add_membership(
        desk.db,
        task_id=desk.mine.task.id,
        user_id=await user_id_of(desk.db, "caller@example.com"),
        task_role=role,
    )
    return member.id


async def _add_reviewer(desk: Desk) -> httpx.Response:
    body = {
        "userId": str(await user_id_of(desk.db, "caller@example.com")),
        "taskRole": "reviewer",
    }
    return await json_request(
        desk.mine.task.leader, "POST", memberships_path(desk.mine.task.id), body
    )


async def _end(desk: Desk, member: uuid.UUID, how: str) -> httpx.Response:
    """Disable or remove a membership as the project leader does."""
    leader, task_id = desk.mine.task.leader, desk.mine.task.id
    if how == "disabled":
        return await json_request(
            leader, "PUT", status_path(task_id, member), {"status": "disabled"}
        )
    return await json_request(leader, "DELETE", membership_path(task_id, member))


async def _changed_at(db: AsyncSession, member: uuid.UUID) -> datetime:
    await db.rollback()
    found = await db.scalar(select(TaskMembership.updated_at).where(TaskMembership.id == member))
    assert found is not None
    return found


@pytest.mark.parametrize("submission_first", [True, False])
async def test_a_role_added_during_the_first_submission(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, submission_first: bool
) -> None:
    """Scenario: 加上角色與送出同時發生: it is taken either way and final from then on."""
    desk = await add_desk(client, account_db)
    if submission_first:
        sent, added = await in_order(
            engine,
            desk.send("submission", label()),
            _add_reviewer(desk),
            stop_before=EVENT,
            waits=False,
        )
    else:
        added, sent = await in_order(
            engine,
            _add_reviewer(desk),
            desk.send("submission", label()),
            stop_before=AUDIT,
            waits=False,
        )

    assert (added.status_code, sent.status_code) == (201, 200), (added.text, sent.text)
    assert_status(await desk.send("submission", label("neutral")), 409, FINAL)
    assert await _actions(desk) == ["submitted"]


async def test_a_role_added_while_a_changed_answer_is_submitted_again(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 加上角色與送出同時發生: the submission is first, so it stands."""
    desk = await add_desk(client, account_db)
    await desk.wrote("submission", label())

    sent, added = await in_order(
        engine,
        desk.send("submission", label("neutral")),
        _add_reviewer(desk),
        stop_before=EVENT,
        waits=False,
    )

    assert (sent.status_code, added.status_code) == (200, 201)
    assert await _actions(desk) == ["submitted", "submitted"]
    assert_status(await desk.send("submission", label()), 409, FINAL)


async def test_a_role_added_before_a_changed_answer_is_submitted_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await add_desk(client, account_db)
    await desk.wrote("submission", label())
    assert (await _add_reviewer(desk)).status_code == 201

    assert_status(await desk.send("submission", label("neutral")), 409, FINAL)

    [record] = await desk.records()
    assert record.answer_payload["outputs"][0]["value"] == {"paths": [["positive"]]}
    assert await _actions(desk) == ["submitted"]


@pytest.mark.parametrize("how", ["disabled", "removed"])
async def test_a_role_that_ends_after_the_submission_keeps_it_final(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, how: str
) -> None:
    """Scenario: 停用角色與送出同時發生: the end of the role waits for the submission."""
    desk = await add_desk(client, account_db)
    reviewer = await _role(desk)

    sent, ended = await in_order(
        engine,
        desk.send("submission", label()),
        _end(desk, reviewer, how),
        stop_before=EVENT,
    )

    assert (sent.status_code, ended.is_success) == (200, True), ended.text
    [record] = await desk.records()
    assert record.submitted_at is not None
    assert await _changed_at(account_db, reviewer) >= record.submitted_at
    assert_status(await desk.send("submission", label("neutral")), 409, FINAL)


@pytest.mark.parametrize("how", ["disabled", "removed"])
async def test_a_role_whose_end_was_asked_for_before_the_submission_but_came_after_it(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, how: str
) -> None:
    """Scenario: 停用角色與送出同時發生: the request began first and waited for the task.

    Dated when it was asked for, the role would seem to have ended before the submission, and the
    answer could be changed.
    """
    desk = await add_desk(client, account_db)
    reviewer = await _role(desk)

    if engine.dialect.name == "sqlite":
        await desk.wrote("submission", label())
        ended = await _end(desk, reviewer, how)
    else:
        async with held_task(engine, touch(desk.mine.task.id)):
            ending = asyncio.create_task(_end(desk, reviewer, how))
            await until_one_waits(engine)
            await desk.wrote("submission", label())
        ended = await asyncio.wait_for(ending, WAIT_SECONDS)

    assert ended.is_success, ended.text
    assert_status(await desk.send("submission", label("neutral")), 409, FINAL)


@pytest.mark.parametrize("how", ["disabled", "removed"])
async def test_a_role_that_ends_before_the_submission_leaves_it_open(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, how: str
) -> None:
    """Scenario: 停用角色與送出同時發生: the submission waits and is dated after the end."""
    desk = await add_desk(client, account_db)
    reviewer = await _role(desk)

    ended, sent = await in_order(
        engine,
        _end(desk, reviewer, how),
        desk.send("submission", label()),
        stop_before=AUDIT,
    )

    assert (ended.is_success, sent.status_code) == (True, 200), ended.text
    [record] = await desk.records()
    assert record.submitted_at is not None
    assert await _changed_at(account_db, reviewer) < record.submitted_at
    assert (await desk.wrote("submission", label("neutral")))["status"] == "submitted"


@pytest.mark.parametrize("how", ["disabled", "removed"])
async def test_a_submission_that_waits_for_a_role_to_end_is_dated_after_it(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, how: str
) -> None:
    """Scenario: 停用角色與送出同時發生: the submission began first, but the role was locked.

    The role is locked and ended on a connection of its own, because an end that is stopped has
    read its clock already. SQLite has no lock of a row to wait for, so there it ends first.
    """
    desk = await add_desk(client, account_db)
    reviewer = await _role(desk)
    row = TaskMembership.id == reviewer

    async with engine.connect() as ending:
        sending = None
        if engine.dialect.name != "sqlite":
            await ending.execute(
                select(TaskMembership.id).where(row).with_for_update(key_share=True)
            )
            sending = asyncio.create_task(desk.send("submission", label()))
            await until_one_waits(engine)
        now = utc_now()
        await ending.execute(
            update(TaskMembership).where(row).values(membership_status=how, updated_at=now)
        )
        await ending.commit()
    sent = await asyncio.wait_for(sending or desk.send("submission", label()), WAIT_SECONDS)

    assert sent.status_code == 200, sent.text
    [record] = await desk.records()
    assert record.submitted_at is not None
    assert record.submitted_at > now
    assert (await desk.wrote("submission", label("neutral")))["status"] == "submitted"


async def _name_reviewer(engine: AsyncEngine, desk: Desk, reviewer: uuid.UUID) -> bool:
    """Add a row whose foreign key points at the membership, on a connection of its own."""
    async with engine.begin() as connection:
        await connection.execute(
            insert(TaskReviewerRosterMember).values(
                task_id=desk.mine.task.id,
                reviewer_membership_id=reviewer,
                can_arbitrate=False,
                sort_order=9,
            )
        )
    return True


@pytest.mark.parametrize("holder", ["submission", "disabling"])
async def test_a_locked_role_does_not_hold_back_rows_that_name_it(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, holder: str
) -> None:
    """Scenario: 鎖住角色時不擋住指向他的新資料. Work assigned to him would deadlock with it."""
    desk = await add_desk(client, account_db)
    reviewer = await _role(desk)
    holding: Any = (
        (desk.send("submission", label()), EVENT)
        if holder == "submission"
        else (_end(desk, reviewer, "disabled"), "UPDATE task_membership SET membership_status")
    )

    held, named = await in_order(
        engine,
        holding[0],
        _name_reviewer(engine, desk, reviewer),
        stop_before=holding[1],
        waits=False,
    )

    assert (held.status_code, named) == (200, True), held.text
