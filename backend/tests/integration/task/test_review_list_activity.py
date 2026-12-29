"""What was done last with a unit of a reviewer's list, and how long it took (spec 04-01).

Covers "處理狀況有動作、時間與累計耗時" of the spec review-unit-list, the platform's half.
Which event somebody may know about is decided and tested in the history
(``test_history_reader_reviewer.py``).
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.history_types import WorkTiming
from tests.support.history import Person, add_event, minutes
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import add_floor
from tests.support.review_list import another, listed
from tests.support.review_units import review_unit
from tests.support.review_workspace import Reviewer, as_reviewer

pytestmark = pytest.mark.integration

JIA, YI = range(2)


async def _jia(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> Reviewer:
    how = {"reviewers": 2, "slots": 0, "kind": "dry_run", "pending": [JIA]} | how
    floor = await add_floor(client, db, **how)
    return await as_reviewer(client, floor, floor.reviewers[JIA])


async def _author(who: Reviewer) -> Person:
    member = who.floor.annotators[0].member
    return Person(await who.floor.user_of(member), "author", member, "annotator")


async def _worked(
    who: Reviewer, slot: uuid.UUID, *times: tuple[float, int | None], action: str = "submitted"
) -> None:
    """Leave an event for each time: the minute the work began in, and how many seconds it took."""
    author = await _author(who)
    for number, (start, seconds) in enumerate(times):
        begun = minutes(start)
        timing = (
            WorkTiming.unknown(begun)
            if seconds is None
            else WorkTiming.measured(begun, seconds * 1000)
        )
        await add_event(
            who.floor.db, slot, author, action, "work", at=minutes(60 + number), timing=timing
        )


def _activity(row: dict[str, Any]) -> tuple[Any, Any, Any]:
    return row["lastAction"], row["lastActivityAt"], (row["review"] or {}).get("totalTime")


async def test_his_own_unit_has_the_action_the_time_and_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S149] 審核員看得到累計耗時, the platform's half."""
    jia = await _jia(client, account_db)
    await _worked(jia, jia.floor.prepared[0], (0, 45))

    [row] = (await listed(jia))["items"]

    assert _activity(row) == (
        "submitted",
        "2026-12-23T03:00:00.000Z",
        {"state": "measured", "leadTimeMs": 45_000},
    )


async def test_one_opening_counts_once_with_its_longest_time(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S150] 累計耗時同一次開啟取最大: 80, 40 and 25 seconds."""
    jia = await _jia(client, account_db)
    [slot] = jia.floor.prepared
    await _worked(jia, slot, (0, 30), (0, 80), (10, 40))
    await add_event(
        account_db,
        slot,
        await _author(jia),
        "submitted",
        "old",
        at=minutes(50),
        lead_only_ms=25_000,
    )

    [row] = (await listed(jia))["items"]

    assert row["review"]["totalTime"] == {"state": "measured", "leadTimeMs": 145_000}


async def test_a_time_nobody_can_tell_makes_the_total_unknown(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S60] 失效時間不當結束時間: no number, neither a guess nor one that is too small."""
    jia = await _jia(client, account_db)
    await _worked(jia, jia.floor.prepared[0], (0, 30), (10, None))

    [row] = (await listed(jia))["items"]

    assert row["review"]["totalTime"] == {"state": "unknown", "leadTimeMs": None}


async def test_events_without_any_time_are_unknown_and_no_event_is_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """clarification A-3; and 沒有事件時整格空白."""
    jia = await _jia(client, account_db, pending=[JIA, JIA])
    untimed, silent = jia.floor.prepared
    await add_event(account_db, untimed, await _author(jia), "submitted", "untimed")

    first, second = (await listed(jia))["items"]

    assert first["lastAction"] == "submitted"
    assert first["review"]["totalTime"] == {"state": "unknown", "leadTimeMs": None}
    assert (second["unitId"], *_activity(second)) == (str(silent), None, None, None)


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_who_may_not_know_the_time_is_not_told_that_there_is_one(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str
) -> None:
    """[04-01-S232] 三種列不顯示累計耗時 (1) and (2); #1350 tests the third."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    who = await as_reviewer(client, floor, arbiter)
    disputed, owed = floor.prepared
    for slot in floor.prepared:
        await _worked(who, slot, (0, 45))
    await review_unit(db, disputed, other)
    await who.owes(owed)

    rows = (await listed(who, locale=locale))["items"]

    assert [row["lastAction"] for row in rows] == ["submitted"] * 2
    assert all(row["lastActivityAt"] for row in rows)
    assert rows[0]["review"]["totalTime"] is None
    assert rows[1]["review"] is None
    assert "leadTimeMs" not in str(rows)


async def test_a_page_asks_the_history_once_and_keeps_its_own_order(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The last of the page did something first; the order is the list's (D2)."""
    jia = await _jia(client, account_db, pending=[JIA] * 6)
    slots = jia.floor.prepared
    more, _ = await another(jia.floor, slots[0], "乙", jia.member)
    for number, slot in enumerate(reversed(slots)):
        await _worked(jia, slot, (number, 10 + number))

    counted = []
    for limit in (1, 7):
        with sent_statements(app.state.engine.sync_engine) as sent:
            rows = (await listed(jia, limit=limit))["items"]
        counted.append(sum("annotation_history_event" in each for each in sent))
        assert len(rows) == limit

    assert [row["unitId"] for row in rows] == [str(e) for e in (slots[0], more, *slots[1:])]
    times = [(row["review"]["totalTime"] or {}).get("leadTimeMs") for row in rows]
    assert times == [15_000, None, 14_000, 13_000, 12_000, 11_000, 10_000]
    assert counted == [1, 1]
