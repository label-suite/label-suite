"""How far the reviews of a whole task are (spec review-task-summary).

The numbers are those of the run, whoever asks. The dashboard will read several tasks with the same
reader (#736), so both are held against each other here.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import AnnotationTaskRepository
from app.modules.task.service.review_summary import ReviewSummaryReader
from tests.support.annotation_list import exclude_slot, ok_data, set_task
from tests.support.browser import Browser
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.review_floor import Floor, add_floor
from tests.support.review_list import another, listed
from tests.support.review_sending import ONE, desk, really_review
from tests.support.review_summary import ask, told
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import as_reviewer
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import (
    add_official_run,
    add_result,
    add_trial_round,
    close_current_cycle,
)

pytestmark = pytest.mark.integration

DISPUTE = {ONE: {"decision": "bypass", "reason": "made up"}}


def _units(data: Mapping[str, Any]) -> tuple[Any, ...]:
    """Return all, pending and disputed units, the coverage and whether it is completed."""
    names = ("unitCount", "pendingCount", "disputedCount", "coverageRate", "isCompleted")
    return tuple(data[name] for name in names)


# --- 個數 ---------------------------------------------------------------------------------


async def test_nothing_has_to_be_reviewed_for_a_summary(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有任何審核紀錄也要推導, also for units nobody can take."""
    floor = await add_floor(
        client, account_db, kind="dry_run", reviewers=2, pending=[0, 1, None, 0, None], slots=1
    )
    data = await told(await as_reviewer(client, floor, floor.reviewers[0]))

    assert _units(data) == (5, 5, 0, 0.0, False)
    assert data["runId"] == str(floor.work.run_id)


async def test_the_summary_follows_what_is_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 送出之後摘要跟著變, 狀態操作後即時反映; the reviews are sent for real."""
    floor, jia = await desk(client, account_db, slots=4)
    waiting, disputed, *settled = floor.slots
    before = await told(jia.who)
    await jia.sent(disputed, DISPUTE)
    for unit in settled:
        await jia.sent(unit)
    between = await told(jia.who)
    await jia.sent(waiting)

    assert _units(before) == (4, 4, 0, 0.0, False)
    assert _units(between) == (4, 1, 1, 75.0, False)
    # Everything is reviewed, but a dispute is left.
    assert _units(await told(jia.who)) == (4, 0, 1, 100.0, False)


async def test_a_list_and_a_dashboard_read_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S144] 清單與儀表板同源, the platform's half: several tasks at once, each its own."""
    db, floors, people = account_db, [], []
    for name, pending in (("a", [0, 0, 0]), ("b", [0])):
        floors.append(
            await add_floor(client, db, kind="dry_run", name=name, pending=pending, slots=0)
        )
        people.append(await as_reviewer(client, floors[-1], floors[-1].reviewers[0]))
    await review_unit(db, floors[1].prepared[0], floors[1].reviewers[0], settled=True)
    shown = [await told(who) for who in people]
    tasks = AnnotationTaskRepository(db)
    rows = [await tasks.find(who.floor.ready.id, who.user_id, "reviewer") for who in people]
    assert None not in rows

    for run_type in (None, "dry_run"):
        found = await ReviewSummaryReader(db, catalog=OUTPUT_TYPE_CATALOG).read(
            [row for row in rows if row is not None],
            run_type,  # type: ignore[arg-type]
        )
        for floor, data in zip(floors, shown, strict=True):
            each = found[floor.ready.id]
            units = each.units
            assert (each.run_type, str(each.run_id)) == ("dry_run", data["runId"])
            assert (units.total, units.pending, units.disputed) == _units(data)[:3]
            assert (float(each.coverage_rate), each.is_completed) == _units(data)[3:]
            assert each.agreement is not None and each.agreement.kind == data["agreement"]["kind"]
    assert [data["pendingCount"] for data in shown] == [3, 0]
    assert [data["isCompleted"] for data in shown] == [False, True]


async def test_an_earlier_cycle_is_not_mixed_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S190] 沒有進行中的回合不混入舊一輪, whichever stage is looked at."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[0, 0], slots=1)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    before = await told(who)
    await close_current_cycle(account_db, floor.ready.id)

    assert _units(before)[:2] == (2, 2)
    for stage in ("dry_run", "official_run"):
        data = await told(who, runType=stage)
        assert _units(data) == (0, 0, 0, 0.0, False)
        assert (data["runId"], data["itemCount"], data["unsubmittedItemCount"]) == (None, 0, 0)
        assert (await listed(who, runType=stage))["total"] == 0
        assert data["agreement"] == {
            "kind": "unavailable",
            "value": None,
            "metCount": None,
            "thresholdCount": None,
        }


@pytest.mark.parametrize("state", ["pending", "disputed"])
async def test_an_excluded_unit_is_not_counted(
    client: httpx.AsyncClient, account_db: AsyncSession, state: str
) -> None:
    """Scenario: 被排除的單位不算進個數, the summary and his list; the rest is finalized."""
    floor = await add_floor(client, account_db, kind="dry_run", pending=[0, 0], slots=0)
    [gone, kept], jia = floor.prepared, floor.reviewers[0]
    await review_unit(account_db, kept, jia, settled=True)
    if state == "disputed":
        await review_unit(account_db, gone, jia)
    who = await as_reviewer(client, floor, jia)
    before = await told(who)
    await exclude_slot(account_db, gone)
    after = await told(who)

    assert (before["unitCount"], before[f"{state}Count"], before["isCompleted"]) == (2, 1, False)
    assert _units(after) == (1, 0, 0, 100.0, True)
    assert (await listed(who))["total"] == 1


# --- 已完成 -------------------------------------------------------------------------------


async def test_a_few_finalized_units_are_not_a_completed_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有送齊就不算已完成, the platform's half of all three."""
    floor = await add_floor(client, account_db, kind="dry_run", pending=[0] * 3, slots=5)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    for unit in floor.prepared:
        await review_unit(account_db, unit, who.member, settled=True)
    some = await told(who)
    await floor.submit(*range(5))
    for unit in floor.slots:
        await review_unit(account_db, unit, who.member, settled=True)
    everything = await told(who)
    none = await add_floor(client, account_db, kind="dry_run", name="b", slots=2)
    nothing = await told(await as_reviewer(client, none, none.reviewers[0]))

    assert _units(some) == (3, 0, 0, 100.0, False)
    assert (some["itemCount"], some["unsubmittedItemCount"]) == (8, 5)
    assert _units(everything) == (8, 0, 0, 100.0, True)
    assert _units(nothing) == (0, 0, 0, 0.0, False)


async def test_one_annotator_who_has_not_submitted_keeps_it_open(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只送出一部分或被排除的: three annotators of one item, and one of them is late."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", pending=[0], slots=0)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    second, _ = await another(floor, floor.prepared[0], "b", who.member)
    late, _ = await another(floor, floor.prepared[0], "c", None, status="saved")
    for unit in (floor.prepared[0], second):
        await review_unit(db, unit, who.member, settled=True)
    before = await told(who)
    await exclude_slot(db, late)
    after = await told(who)

    assert _units(before) == (2, 0, 0, 100.0, False)
    # Somebody has submitted the item, so it is no entry of its own.
    assert before["unsubmittedItemCount"] == 0
    assert _units(after) == (2, 0, 0, 100.0, True)


# --- 一致性指標 ----------------------------------------------------------------------------


async def _agreements(
    client: httpx.AsyncClient,
    db: AsyncSession,
    outputs: Sequence[str],
    rounds: Sequence[tuple[str, Sequence[float | None]]],
) -> tuple[Browser, ReadyTask, uuid.UUID]:
    """Return a reviewer of a task with these rounds, each with its status and its values."""
    task = await add_ready_task(client, db, status="dry_run_in_progress", outputs=outputs)
    who = await sign_in(client, db, f"{uuid.uuid4().hex}@example.com", Role(task.id, "reviewer"))
    round_id = uuid.uuid4()
    for status, values in rounds:
        row = await add_trial_round(db, task.id, ended=status != "pending", iaa_status=status)
        round_id = row.round_id
        if values:
            await add_result(db, round_id, *values)
    return who, task, round_id


async def test_both_stages_have_the_agreement_of_the_last_computed_round(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 好幾種輸出類型的 IAA 寫達標數, 計算失敗的回合不算算完: what is stored is read."""
    outputs = ("single_label", "multi_label", "free_text")
    who, task, round_id = await _agreements(
        client, account_db, outputs, [("done", (0.9, 0.5, None)), ("failed", ())]
    )
    dry = ok_data(await ask(who, task.id))
    await add_official_run(account_db, task.id, round_id=round_id)
    await set_task(account_db, task.id, status="official_run_in_progress")
    official = ok_data(await ask(who, task.id, runType="official_run"))

    assert dry["agreement"] == official["agreement"]
    assert dry["agreement"] == {
        "kind": "passed",
        "value": None,
        "metCount": 1,
        "thresholdCount": 2,
    }


@pytest.mark.parametrize(
    ("outputs", "values", "agreement"),
    [
        (("single_label",), (0.8149,), ("value", 0.8149)),
        (("single_label",), (None,), ("unavailable", None)),
        (("free_text",), (None,), None),
    ],
)
async def test_the_agreement_of_one_output_type(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    outputs: Sequence[str],
    values: Sequence[float | None],
    agreement: tuple[str, float | None] | None,
) -> None:
    """The value is not rounded, and a task without a threshold says nothing at all."""
    who, task, _ = await _agreements(client, account_db, outputs, [("done", values)])

    found = ok_data(await ask(who, task.id))["agreement"]

    assert (None if found is None else (found["kind"], found["value"])) == agreement


async def test_the_agreement_of_an_earlier_cycle_does_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The second of 好幾種輸出類型的 IAA 寫達標數: the new cycle has no computed round yet."""
    who, task, _ = await _agreements(client, account_db, ("single_label",), [("done", (0.9,))])
    await close_current_cycle(account_db, task.id)
    await add_trial_round(account_db, task.id)
    await set_task(account_db, task.id, status="dry_run_in_progress")

    data = ok_data(await ask(who, task.id))

    assert (data["cycleNo"], data["roundNo"]) == (2, 1)
    assert data["agreement"]["kind"] == "unavailable"


# --- 缺了審核單位 --------------------------------------------------------------------------

Prepare = Callable[[Floor, uuid.UUID], Awaitable[None]]


async def _the_only_one(floor: Floor, member: uuid.UUID) -> None:
    """Leave no other submission."""


async def _one_waits(floor: Floor, member: uuid.UUID) -> None:
    await floor.submit(1)
    await give_unit(floor.db, floor.slots[1], member)


async def _all_finalized(floor: Floor, member: uuid.UUID) -> None:
    await floor.submit(1, 2)
    for slot in floor.slots[1:]:
        await really_review(floor, slot, member, settled=True)


MISSING: Mapping[str, tuple[int, Prepare]] = {
    "the only unit": (1, _the_only_one),
    "another one is pending": (3, _one_waits),
    "the others are finalized": (3, _all_finalized),
}


@pytest.mark.parametrize("case", MISSING)
async def test_a_submission_without_its_unit_gives_no_numbers(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    case: str,
) -> None:
    """Scenario: 已送出的標記缺了審核單位時不給數字, whatever is left and never "completed"."""
    slots, prepare = MISSING[case]
    # Accepting the last unit would end a dry run, and then nothing more can be submitted.
    floor = await add_floor(client, account_db, kind="official_run", slots=slots)
    member = floor.reviewers[0]
    await floor.submit(0)
    await prepare(floor, member)
    who = await as_reviewer(client, floor, member)
    whole = await told(who)
    lost = floor.slots[0]
    unit = AnnotationReviewUnit
    await account_db.execute(delete(unit).where(unit.assignment_id == lost))
    await account_db.commit()
    caplog.set_level(logging.DEBUG)

    response = await ask(who.browser, floor.ready.id, runType=floor.kind)

    assert whole["isCompleted"] is False
    body = assert_status(response, 500, "INTERNAL_ERROR")
    assert body["data"] is None and body["errors"] is None
    app_log = "\n".join(
        record.getMessage() + (record.exc_text or "")
        for record in caplog.records
        if record.name.startswith("app")
    )
    assert "a submitted slot has no review unit" in app_log
    for name in (lost, await floor.item_of(lost)):
        assert str(name) not in response.text + app_log
