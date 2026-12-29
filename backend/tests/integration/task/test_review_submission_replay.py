"""Sending the same review again (spec review-submission "重送得到同一個結果，別的內容不覆蓋";
annotation-review-submission system-design §重送).

A lost response, a second click and a second window are all answered by what is stored.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskTrialRound
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.closing import RunningTask, assert_last_action_replays, run_state
from tests.support.lifecycle import closure, send_closure
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, desk, kept
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


async def _running(db: AsyncSession, floor: Floor) -> RunningTask:
    """Return the floor's run as the shared checks of closing actions take it."""
    [round_id] = await db.scalars(
        select(TaskTrialRound.id).where(TaskTrialRound.task_run_cycle_id == floor.work.cycle_id)
    )
    await db.commit()
    return RunningTask(floor.ready, floor.kind, round_id, floor.work, floor.slots)


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_review_that_ended_the_run_can_be_sent_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: str
) -> None:
    """Scenario: 讓回合結束的那一次重送; the official run is completed by its leader."""
    floor, jia = await desk(audit_client, audit_db, kind=kind)
    [unit] = floor.slots
    body = await jia.body(unit)

    async def send() -> dict[str, Any]:
        return ok_data(await jia.send_body(unit, body))

    async def complete() -> None:
        done = await send_closure(floor.ready.leader, floor.ready.id, closure("completed"))
        assert done.status_code == 201, done.text

    running = await _running(audit_db, floor)
    first = await send()
    if kind == "official_run":
        await complete()
    before = await kept(audit_db)

    assert first["state"] == "finalized"
    assert await assert_last_action_replays(audit_db, running, send) == first
    assert (await kept(audit_db)).written() == before.written()
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if kind == "dry_run" else "completed"
    )


async def test_only_the_content_makes_it_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Another window has measured another time and seen no review yet; nothing more is written."""
    floor, jia = await desk(client, account_db, slots=2)
    unit, _ = floor.slots
    body = await jia.body(unit, DISPUTE)
    first = ok_data(await jia.send_body(unit, body))
    before = await kept(account_db)

    for changes in (
        {},
        {"startedAt": "2026-12-20T01:00:00.000Z", "leadTimeMs": None},
        {"reviewRevision": "CANARY"},
    ):
        again = ok_data(await jia.send_body(unit, body | changes))
        assert again == first

    assert first["state"] == "disputed"
    assert (await kept(account_db)).written() == before.written()


async def test_the_answer_goes_on_from_what_is_there_now(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It is worked out again: another unit was reviewed since the response was lost."""
    floor, jia = await desk(client, account_db, slots=3)
    unit, second, third = floor.slots
    body = await jia.body(unit)
    first = ok_data(await jia.send_body(unit, body))
    await jia.sent(second)

    again = ok_data(await jia.send_body(unit, body))

    assert (first["actionable"]["count"], first["actionable"]["next"]["unitId"]) == (2, str(second))
    assert (again["actionable"]["count"], again["actionable"]["next"]["unitId"]) == (1, str(third))


@pytest.mark.parametrize("settles", [True, False], ids=["settled", "in dispute"])
async def test_other_content_from_a_window_that_has_not_seen_the_review_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, settles: bool
) -> None:
    """Scenario: 兩個視窗同時送不同的內容 (04-02-S431), one after the other."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    late = await jia.body(unit, {ONE: {"decision": "bypass", "reason": "CANARY-late"}})
    await jia.sent(unit, {} if settles else DISPUTE)
    before = await kept(account_db)

    # Whatever is wrong inside is not told: there is a review he has not seen.
    for body in (late, late | {"outputs": [late["outputs"][0] | {"decision": None}]}):
        response = await jia.send_body(unit, body)
        assert_status(response, 409, "REVIEW_SUBMISSION_CONFLICT")
        for word in ("CANARY", "negative", "one"):
            assert word not in response.json()["message"]

    assert (await kept(account_db)).written() == before.written()
