"""What was done last with a unit of a reviewer's list, and how long it took (spec 04-01).

Covers "處理狀況有動作、時間與累計耗時" of the spec review-unit-list, the platform's half.
Which event somebody may know about is decided and tested in the history
(``test_history_reader_reviewer.py``).
"""

import uuid
from itertools import product
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.history_types import WorkTiming
from tests.support.annotation_writes import label, output
from tests.support.history import Person, add_event, minutes
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import add_floor
from tests.support.review_list import another, listed
from tests.support.review_sending import ONE, TWO, desk, really_review
from tests.support.review_workspace import Reviewer, as_reviewer
from tests.support.ruling import really_rule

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
    """[04-01-S232] 三種列不顯示累計耗時: one he can rule on, one he still has to annotate himself,
    and one that is not his and that he ruled on."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1, 0], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    who = await as_reviewer(client, floor, arbiter)
    disputed, owed, ruled = floor.prepared
    for slot in floor.prepared:
        await _worked(who, slot, (0, 45))
    for slot in (disputed, ruled):
        await really_review(floor, slot, other)
    await really_rule(who, ruled)
    await who.owes(owed)

    rows = (await listed(who, locale=locale))["items"]

    assert [row["lastAction"] for row in rows] == ["bypassed", "submitted", "adjudicated"]
    assert all(row["lastActivityAt"] for row in rows)
    assert rows[0]["review"]["totalTime"] is None
    assert (rows[2]["state"], rows[2]["review"]["totalTime"]) == ("finalized", None)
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


# --- 真的送出的審核 ---------------------------------------------------------------------

MARKS = output(TWO, {"paths": [["emotion"]]})
DECIDED: dict[str, dict[str, Any]] = {
    "accept": {},
    "modify": {"decision": "modify"},
    "bypass": {"decision": "bypass"},
}
OTHER = {ONE: label("negative"), TWO: MARKS}
SHOWN = {"accept": "accepted", "modify": "modified", "bypass": "bypassed"}
CHANGED = "accept, another answer"


def _decided(outputs: tuple[str, ...], mix: tuple[str, ...]) -> dict[str, dict[str, Any]]:
    """Return what a reviewer sends for each output type, another answer where it is changed."""
    return {
        key: DECIDED.get(decision, {}) | (OTHER[key] if decision in ("modify", CHANGED) else {})
        for key, decision in zip(outputs, mix, strict=True)
    }


@pytest.mark.parametrize("outputs", [(ONE, TWO), (TWO, ONE)], ids=["in order", "turned round"])
async def test_the_last_action_of_a_mixed_review_is_what_led_to_the_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession, outputs: tuple[str, ...]
) -> None:
    """[04-01-S242] 一次審核有好幾種決策時的最後動作: every mix in both orders of the settings.

    One submission writes an event per output type at the same time and the last one written counts
    (spec 04-01 §處理狀況 第 52 條), so a unit in dispute says that it was accepted only when every
    output type was, and the dispute comes from an answer that was changed all the same.
    """
    mixes = [*product((*DECIDED, CHANGED), repeat=2)]
    # One more slot keeps the round open.
    floor, jia = await desk(client, account_db, outputs=outputs, slots=len(mixes) + 1)
    for unit, mix in zip(floor.slots, mixes, strict=False):
        await jia.sent(unit, _decided(outputs, mix))

    rows = (await listed(jia.who))["items"]

    for row, mix in zip(rows, mixes, strict=False):
        leading = [each for each in mix if each in ("modify", "bypass")] or ["accept"]
        state = "finalized" if mix == ("accept", "accept") else "disputed"
        assert (row["state"], row["lastAction"]) == (state, SHOWN[leading[-1]]), mix
    assert (rows[-1]["state"], rows[-1]["lastAction"]) == ("pending", "submitted")


async def test_a_changed_review_has_the_last_action_of_the_change(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same rule for every review of a unit, and the newest review counts."""
    outputs = (ONE, TWO)
    floor, jia = await desk(client, account_db, outputs=outputs, slots=2)
    unit = floor.slots[0]
    shown = []
    for mix in (("modify", "accept"), ("bypass", "accept"), ("accept", "modify"), ("accept",) * 2):
        await jia.sent(unit, _decided(outputs, mix))
        row = (await listed(jia.who))["items"][0]
        shown.append((row["state"], row["lastAction"]))

    assert shown == [
        ("disputed", "modified"),
        ("disputed", "bypassed"),
        ("disputed", "modified"),
        ("finalized", "accepted"),
    ]


async def test_a_sent_review_changes_its_row_and_the_numbers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Before and after: the state, the action, the time and the total, a filter and its number."""
    floor, jia = await desk(client, account_db, slots=2)
    unit = str(floor.slots[0])

    async def told() -> tuple[dict[str, Any], dict[str, int]]:
        [row] = [each for each in (await listed(jia.who))["items"] if each["unitId"] == unit]
        states = ("pending", "disputed", "finalized")
        return row, {state: (await listed(jia.who, state=state))["total"] for state in states}

    before, waiting = await told()
    await jia.sent(floor.slots[0], {ONE: {"decision": "bypass", "reason": "made up"}})
    disputed, reviewed = await told()
    await jia.sent(floor.slots[0])
    settled, done = await told()

    assert [row["state"] for row in (before, disputed, settled)] == [
        "pending",
        "disputed",
        "finalized",
    ]
    assert [row["lastAction"] for row in (before, disputed, settled)] == [
        "submitted",
        "bypassed",
        "accepted",
    ]
    assert before["lastActivityAt"] < disputed["lastActivityAt"] < settled["lastActivityAt"]
    totals = [row["review"]["totalTime"]["leadTimeMs"] for row in (before, disputed, settled)]
    # Both reviews were begun at the same time, so they count once.
    assert totals[1] - totals[0] == 42_000
    assert totals[2] == totals[1]
    assert waiting == {"pending": 2, "disputed": 0, "finalized": 0}
    assert reviewed == {"pending": 1, "disputed": 1, "finalized": 0}
    assert done == {"pending": 1, "disputed": 0, "finalized": 1}
    assert before | {"state": "", "lastAction": "", "lastActivityAt": "", "review": ""} == (
        settled | {"state": "", "lastAction": "", "lastActivityAt": "", "review": ""}
    )
