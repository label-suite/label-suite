"""One answer of the annotation workspace is one moment, writes nothing, and costs the same number
of statements however much there is (spec annotation-workspace-access "一個回應讀自同一個時間點且
不留紀錄", "大量資料的讀取在時間上限內").

The change is committed on another connection while the request stands between two statements.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.annotation_list import (
    SENT,
    exclude_slot,
    ok_data,
    set_task,
    work_on,
)
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.annotation_workspace import (
    FRAME,
    QUEUE,
    Workspace,
    add_workspace,
    hand_over,
    part_path,
)
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.pause import read_during
from tests.support.task_list import BASE_TIME, sign_in, user_id_of
from tests.support.trial_rounds import RoundRow, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"
QUESTION = "question"

type Change = Callable[[AsyncSession, Workspace, RoundRow], Awaitable[None]]


async def _lose_the_role(db: AsyncSession, mine: Workspace, status: str) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == mine.member)
        .values(membership_status=status)
    )
    await db.commit()


async def _disable(db: AsyncSession, mine: Workspace, _run: RoundRow) -> None:
    await _lose_the_role(db, mine, "disabled")


async def _remove(db: AsyncSession, mine: Workspace, _run: RoundRow) -> None:
    await _lose_the_role(db, mine, "removed")


async def _reassign(db: AsyncSession, mine: Workspace, run: RoundRow) -> None:
    await hand_over(db, run.slots[2], mine.task.annotators[0])


async def _exclude(db: AsyncSession, _mine: Workspace, run: RoundRow) -> None:
    await exclude_slot(db, run.slots[2])


async def _next_round(db: AsyncSession, mine: Workspace, _run: RoundRow) -> None:
    await add_trial_round(db, mine.task.id, holders=[mine.member])


async def _back_to_draft(db: AsyncSession, mine: Workspace, _run: RoundRow) -> None:
    await close_current_cycle(db, mine.task.id)


async def _archive(db: AsyncSession, mine: Workspace, _run: RoundRow) -> None:
    by = await user_id_of(db, CALLER)
    await set_task(db, mine.task.id, archived_at=BASE_TIME, archived_by_user_id=by)


CHANGES: dict[str, Change] = {
    "disabled": _disable,
    "reassigned": _reassign,
    "excluded": _exclude,
    "next-round": _next_round,
    "draft-again": _back_to_draft,
    "archived": _archive,
}


async def _five_items(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Workspace, RoundRow]:
    """Return a round of five items of the caller, two of them submitted."""
    mine = await add_workspace(client, db, email=CALLER)
    run = await add_trial_round(db, mine.task.id, holders=[mine.member] * 5)
    await work_on(db, mine.task.id, run, [SENT, SENT])
    return mine, run


def _part(mine: Workspace, part: str) -> tuple[str, dict[str, Any]]:
    """Return a part's path and query with the third item, the one the changes take away."""
    third = str(mine.task.items[2])
    if part == QUESTION:
        return f"{QUEUE}/{third}", {}
    return part, {"datasetItemId": third} if part == FRAME else {}


@pytest.mark.parametrize("change", CHANGES)
@pytest.mark.parametrize(
    ("part", "before"),
    [
        pytest.param(FRAME, "slot_state", id="the-frame-before-the-counts"),
        pytest.param(FRAME, "list_position <=", id="the-frame-before-the-place"),
        pytest.param(FRAME, "FROM task_guideline_version", id="the-frame-before-the-guideline"),
        pytest.param(QUEUE, "slot_state", id="the-queue-before-the-counts"),
        pytest.param(QUEUE, "ORDER BY task_run_item.list_position", id="the-queue-before-the-rows"),
        pytest.param(QUESTION, "FROM task_annotation_assignment", id="the-question-before-whose"),
        pytest.param(QUESTION, "public_payload", id="the-question-before-the-text"),
    ],
)
async def test_a_change_during_the_reading_is_not_half_seen(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    part: str,
    before: str,
    change: str,
) -> None:
    """Scenario: 讀到一半有人動作: the whole answer is from before it."""
    mine, run = await _five_items(client, account_db)
    path, query = _part(mine, part)
    usual = ok_data(await mine.ask(path, **query))

    response = await read_during(
        app.state.engine.sync_engine,
        before,
        mine.ask(path, **query),
        lambda: CHANGES[change](account_db, mine, run),
    )

    assert ok_data(response) == usual
    after = await mine.ask(path, **query)
    assert after.status_code == 404 or after.json()["data"] != usual


@pytest.mark.parametrize("change", ["disabled", "archived"])
@pytest.mark.parametrize("part", [FRAME, QUEUE, QUESTION])
async def test_losing_the_role_after_the_grant_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, part: str, change: str
) -> None:
    """Scenario: 讀到一半有人動作: between the grant and the snapshot."""
    mine, run = await _five_items(client, account_db)
    path, query = _part(mine, part)

    response = await read_during(
        app.state.engine.sync_engine,
        "JOIN task_config_version",
        mine.ask(path, **query),
        lambda: CHANGES[change](account_db, mine, run),
    )

    body = response.json()
    assert (response.status_code, body["code"], body["data"]) == (404, "NOT_FOUND", None)


@pytest.mark.parametrize("change", [_disable, _remove, _archive])
async def test_the_next_reading_after_losing_the_role_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, change: Change
) -> None:
    """Scenario: 開著的時候變了."""
    mine, run = await _five_items(client, account_db)
    parts = [_part(mine, part) for part in (FRAME, QUEUE, QUESTION)]
    for path, query in parts:
        ok_data(await mine.ask(path, **query))

    await change(account_db, mine, run)

    for path, query in parts:
        response = await mine.ask(path, **query)
        assert (response.status_code, response.json()["data"]) == (404, None)


async def test_a_reading_leaves_nothing_behind(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 讀取不留紀錄: no statement writes, the item read ahead included."""
    mine, _run = await _five_items(client, account_db)

    with sent_statements(app.state.engine.sync_engine) as sent:
        await mine.frame()
        await mine.queue()
        for item in mine.task.items[:2]:
            await mine.question(item)

    writes = ("INSERT", "UPDATE", "DELETE", "MERGE", "REPLACE")
    assert sent
    assert not [each for each in sent if each.upper().startswith(writes)]


# --- 句數 ---------------------------------------------------------------------------


async def _statements(app: FastAPI, browser: Browser, path: str, **params: Any) -> int:
    """Return how many ``SELECT`` statements one request sends, asked a second time."""
    query = {"runType": "dry_run", **params}
    ok_data(await browser.request("GET", path, params=query))
    with sent_statements(app.state.engine.sync_engine) as sent:
        ok_data(await browser.request("GET", path, params=query))
    return len([statement for statement in sent if statement.startswith("SELECT")])


async def test_a_long_share_costs_no_more_statements(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 讀取的句數固定 (10 and 2,000 items)."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    counted: dict[int, dict[str, int]] = {}
    for items in (10, 2_000):
        task = await add_large_task(account_db, user_id, items=items)
        await add_large_run(account_db, task, per_item=1)
        last = task.items[-1]
        frame, queue = [part_path(task.task_id, part) for part in (FRAME, QUEUE)]
        counted[items] = {
            "frame": await _statements(app, caller, frame, datasetItemId=str(last)),
            "replaced": await _statements(app, caller, frame, datasetItemId=str(uuid.uuid4())),
            "queue": await _statements(app, caller, queue, limit=10, offset=items - 10),
            "question": await _statements(app, caller, f"{queue}/{last}"),
        }

    assert counted[10] == counted[2_000]
    # After the grant: the task, the counts, the place and the guideline; or the task, whose the
    # item is, what was counted of the columns, which every question reads, its content, and the
    # caller's own answer and other roles. An item that is replaced costs one more.
    assert counted[10]["replaced"] == counted[10]["frame"] + 1
    assert counted[10]["question"] == counted[10]["frame"] + 2
