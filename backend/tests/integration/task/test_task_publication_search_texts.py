"""What a publication does before its first row, so that its list can be searched
(annotator-list-view D3; spec task-publication 「發布之前先備妥搜尋的字」).

The other publication tests start with the texts prepared, as an earlier publication would have
left them (``bind_dataset``). Here they are missing at first.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Iterator, Sequence
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.util import await_only

from app.modules.task.models import TaskConfigVersion, TaskItemSearchText
from tests.factories.datasets import SourceFile, source_file
from tests.support.bound_dataset import bind_dataset
from tests.support.browser import Browser
from tests.support.dataset_change import create_draft
from tests.support.failing_writes import writes_of
from tests.support.pause import WAIT_SECONDS, Pause
from tests.support.publications import (
    NOTHING,
    ReadyTask,
    add_ready_task,
    add_team,
    end_round,
    left_behind,
    next_round,
    official,
    published,
    send_publication,
    stored_runs,
)
from tests.support.search_texts import prepare_search_texts, stored_texts
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.task_settings import basic_info_path, create_task, read_detail, send
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration

PREPARING = "INSERT INTO task_item_search_text"


@contextmanager
def _statements(app: FastAPI) -> Iterator[list[str]]:
    """Collect every statement, and every end of a transaction, in order."""
    engine: Engine = app.state.engine.sync_engine
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(" ".join(statement.split()))

    def end(_conn: Any) -> None:
        seen.append("END")

    event.listen(engine, "before_cursor_execute", record)
    event.listen(engine, "commit", end)
    event.listen(engine, "rollback", end)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)
        event.remove(engine, "commit", end)
        event.remove(engine, "rollback", end)


def _content(statements: Sequence[str]) -> list[str]:
    return [each for each in statements if "dataset_item.public_payload" in each]


async def _texts(db: AsyncSession, task_id: uuid.UUID) -> dict[uuid.UUID, str]:
    """Return the texts of the settings the task has now."""
    version = (await stored_task(db, task_id)).current_config_version_id
    return {item: text for item, (text, _, _) in (await stored_texts(db, version)).items()}


async def _unprepared(client: httpx.AsyncClient, db: AsyncSession, **more: Any) -> ReadyTask:
    """Return a task that can be published, with one input and no text prepared."""
    task = await add_ready_task(client, db, prepared=False, **more)
    version = await db.get_one(
        TaskConfigVersion, (await stored_task(db, task.id)).current_config_version_id
    )
    version.config_payload = {**version.config_payload, "field_role_map": {"text": "input"}}
    await db.commit()
    return task


async def _all_versions(db: AsyncSession) -> set[uuid.UUID]:
    await db.commit()
    return set(await db.scalars(select(TaskItemSearchText.config_version_id).distinct()))


async def test_one_cycle_prepares_once(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 同一輪只備妥一次; and no content is read while the task is locked."""
    task = await _unprepared(audit_client, audit_db)

    with _statements(app) as first:
        await published(task)
    await end_round(audit_db, task.id)
    with _statements(app) as later:
        await published(task, next_round(1))
        await end_round(audit_db, task.id)
        await published(task, official(2))

    assert set(await _texts(audit_db, task.id)) == set(task.items)
    assert len(_content(first)) == 5
    assert _content(later) == []
    locked = False
    for statement in first:
        if statement == "END":
            locked = False
        elif statement.startswith("UPDATE task SET"):
            locked = True
        assert not (locked and "public_payload" in statement)
        assert not (locked and statement.startswith(PREPARING))


async def test_a_repeat_and_a_refusal_prepare_nothing(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 重送與被擋下的發布不備妥."""
    key = uuid.uuid4()
    done = await _unprepared(audit_client, audit_db)
    await published(done, key=key)
    other = await _unprepared(audit_client, audit_db, annotators=2, min_annotators=3)
    running = await _unprepared(audit_client, audit_db, status="dry_run_in_progress")
    before = await _all_versions(audit_db)

    with _statements(app) as statements:
        repeated = await send_publication(done.leader, done.id, key=key)
        short = await send_publication(other.leader, other.id)
        late = await send_publication(running.leader, running.id)

    assert repeated.status_code == 200, repeated.text
    errors = assert_status(short, 400, "TASK_PUBLICATION_INVALID")["errors"]
    assert [error["code"] for error in errors] == ["annotators_short"]
    assert_status(late, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert _content(statements) == []
    assert not any("task_item_search_text" in statement for statement in statements)
    assert await _all_versions(audit_db) == before


async def test_a_failure_after_preparing_can_be_sent_again(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 備妥之後發布失敗可以再發布."""
    task = await _unprepared(audit_client, audit_db)
    engine: Engine = app.state.engine.sync_engine
    key = uuid.uuid4()
    written = [
        *("task", "task_item_search_text", "task", "task_run_cycle", "task_sample_snapshot"),
        *("task_trial_round", "task_run", "task_run_item"),
    ]

    with writes_of(engine, fail_at=len(written)) as reached:
        failed = await send_publication(task.leader, task.id, key=key)

    assert reached == written
    assert_status(failed, 500, "INTERNAL_ERROR")
    assert (await stored_task(audit_db, task.id)).status == "draft"
    assert await left_behind(audit_db) == NOTHING
    texts = await _texts(audit_db, task.id)
    assert set(texts) == set(task.items)

    with _statements(app) as statements:
        again = await send_publication(task.leader, task.id, key=key)
    assert again.status_code == 201, again.text
    assert _content(statements) == []
    assert await _texts(audit_db, task.id) == texts


# --- 備妥期間有人改設定 ---------------------------------------------------------------

TEXT = {"text": "input", "title": "evidence"}
TITLE = {"text": "output", "title": "input"}


async def _editable(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Browser, uuid.UUID, tuple[uuid.UUID, ...]]:
    """Create a task through the API whose input can still be changed."""
    leader, task_id = await create_task(client, db, fieldRoles=TEXT)
    records = [{"text": f"text {n}", "title": f"title {n}"} for n in range(100)]
    dataset = await bind_dataset(
        db, task_id, files=[source_file(records, public=["text", "title"])], prepared=False
    )
    await add_team(db, task_id, annotators=2, reviewers=1, arbiters=1)
    return leader, task_id, dataset.items


async def _save_roles(leader: Browser, task_id: uuid.UUID, roles: dict[str, str]) -> None:
    detail = await read_detail(leader, task_id)
    kept = ("revision", "name", "categories", "inputType", "outputTypes", "listTitle")
    body = {name: detail[name] for name in kept}
    body |= {"fieldRoles": roles, "threadFields": None, "acknowledgeResets": True}
    response = await send(leader, "PUT", basic_info_path(task_id), body)
    assert response.status_code == 200, response.text


@contextmanager
def _before_each(
    engine: Engine, text: str, change: Callable[[], Awaitable[None]]
) -> Iterator[None]:
    """Await ``change`` before every statement that holds ``text``, on other connections."""

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if text in " ".join(statement.split()):
            await_only(change())

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield
    finally:
        event.remove(engine, "before_cursor_execute", before)


async def test_settings_saved_meanwhile_are_the_ones_published(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 備妥期間存了設定: the text is an output by then and cannot be searched."""
    leader, task_id, items = await _editable(audit_client, audit_db)
    changes = iter([TITLE])

    async def change() -> None:
        roles = next(changes, None)
        if roles is not None:
            await _save_roles(leader, task_id, roles)

    with _before_each(app.state.engine.sync_engine, PREPARING, change):
        response = await send_publication(leader, task_id)

    assert response.status_code == 201, response.text
    (run,) = await stored_runs(audit_db, task_id)
    assert (
        run.cycle.config_version_id
        == (await stored_task(audit_db, task_id)).current_config_version_id
    )
    texts = await _texts(audit_db, task_id)
    assert texts == {item: f"title {n}" for n, item in enumerate(items)}


async def test_settings_that_change_every_time_end_the_request(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """設定連續改三次時回 ``409``; nothing is published and nothing waits any longer."""
    leader, task_id, _ = await _editable(audit_client, audit_db)
    seen: list[dict[str, str]] = []

    async def change() -> None:
        roles = TITLE if len(seen) % 2 == 0 else TEXT
        seen.append(roles)
        await _save_roles(leader, task_id, roles)

    with _before_each(app.state.engine.sync_engine, PREPARING, change):
        response = await send_publication(leader, task_id)

    assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert len(seen) == 3
    assert (await stored_task(audit_db, task_id)).status == "draft"
    assert await left_behind(audit_db) == NOTHING


async def test_another_file_of_the_same_shape_is_prepared_too(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The same columns, as many records and no other change: only the content is new.

    The texts of the first file fit the number of the second one's records, so they must not
    count for it.
    """
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [_words("early")], fieldRoles={"text": "input"})
    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    task = ReadyTask(draft.id, leader, team, roster)
    await published(task)
    early = await _texts(audit_db, draft.id)
    await close_current_cycle(audit_db, draft.id)

    replaced = await draft.replace([], [_words("late")])
    assert replaced.status_code == 200, replaced.text
    await published(task)

    late = await _texts(audit_db, draft.id)
    assert (len(early), len(late)) == (100, 100)
    assert not set(early) & set(late)
    assert all(text.startswith("early") for text in early.values())
    assert all(text.startswith("late") for text in late.values())


async def test_texts_of_other_items_under_the_same_version_do_not_count(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """What the program before this one can leave behind: another file, the same version."""
    task = await _unprepared(audit_client, audit_db, files=[_words("early")])
    await prepare_search_texts(audit_db, task.id)
    later = await bind_dataset(audit_db, task.id, files=[_words("late")], prepared=False)

    await published(task)

    texts = await _texts(audit_db, task.id)
    assert set(texts) == set(later.items)
    assert all(text.startswith("late") for text in texts.values())


def _words(word: str) -> SourceFile:
    return source_file([{"text": f"{word} {n}"} for n in range(100)], public=["text"])


# --- 兩個人、中斷 ---------------------------------------------------------------------


async def _published_at_once(
    app: FastAPI, first: Awaitable[httpx.Response], second: Awaitable[httpx.Response]
) -> list[httpx.Response]:
    """Send both; the second starts once the first is preparing, and both prepare together."""
    with Pause(app.state.engine.sync_engine, PREPARING) as pause:
        leading = asyncio.ensure_future(first)
        async with asyncio.timeout(WAIT_SECONDS):
            await pause.reached.wait()
        following = asyncio.ensure_future(second)
        await asyncio.wait({following}, timeout=0.2)
        pause.go_on.set()
        async with asyncio.timeout(WAIT_SECONDS):
            return [await leading, await following]


async def test_of_two_leaders_who_both_prepare_one_publishes(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
) -> None:
    """Scenario: 兩位負責人同時發布而且都要備妥."""
    task = await _unprepared(audit_client, audit_db)
    other = await sign_in(
        audit_client, audit_db, "second@example.com", Role(task.id, "project_leader")
    )

    responses = await _published_at_once(
        app, send_publication(task.leader, task.id), send_publication(other, task.id)
    )

    assert sorted(response.status_code for response in responses) == [201, 409]
    lost = next(response for response in responses if response.status_code == 409)
    assert_status(lost, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert len(await stored_runs(audit_db, task.id)) == 1
    assert set(await _texts(audit_db, task.id)) == set(task.items)


async def test_a_request_that_stopped_while_preparing_is_picked_up(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 備妥到一半中斷."""
    task = await _unprepared(audit_client, audit_db, rows=700)

    with writes_of(app.state.engine.sync_engine, fail_at=3) as reached:
        stopped = await send_publication(task.leader, task.id)
    assert reached == ["task", "task_item_search_text", "task_item_search_text"]
    assert_status(stopped, 500, "INTERNAL_ERROR")
    half = await _texts(audit_db, task.id)
    assert len(half) == 500
    assert await left_behind(audit_db) == NOTHING

    with _statements(app) as statements:
        await published(task)

    assert len(_content(statements)) == 10
    texts = await _texts(audit_db, task.id)
    assert set(texts) == set(task.items)
    assert half.items() <= texts.items()


# --- 誰都看不到 -----------------------------------------------------------------------


async def test_nothing_says_that_something_was_prepared(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """The response and the logs are those of a publication that found everything ready."""
    files = [source_file([{"text": f"CANARY-{n}"} for n in range(100)], public=["text"])]
    seen: list[tuple[list[str], list[str], list[str]]] = []
    for ready in (False, True):
        task = await _unprepared(audit_client, audit_db, files=files)
        if ready:
            await prepare_search_texts(audit_db, task.id)
        caplog.clear()
        with caplog.at_level(logging.INFO):
            response = await send_publication(task.leader, task.id)
        assert response.status_code == 201, response.text
        assert "CANARY" not in response.text + caplog.text
        assert "search" not in response.text + caplog.text
        lines = [f"{record.name} {record.msg}" for record in caplog.records]
        seen.append((sorted(response.headers), sorted(response.json()["data"]), lines))

    assert seen[0] == seen[1]
    assert seen[0][2]
