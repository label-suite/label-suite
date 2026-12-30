"""Every number says which run it is about (spec review-task-summary "數字和它的輪次、回合來自同一次
執行"; api-contract §是不是同一次執行).
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import TASK, member_of, ok_data, read_as, set_task
from tests.support.browser import Browser
from tests.support.publications import add_ready_task, end_round
from tests.support.review_list import ask as ask_list
from tests.support.review_summary import NEXT, SUMMARY, UNSUBMITTED, ask
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_official_run, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

STAGES = ("dry_run", "official_run")


async def _runs(caller: Browser, task_id: uuid.UUID) -> dict[str, tuple[Any, Any, Any]]:
    """Return the cycle, the round and the run each stage shows; every answer has to agree."""
    found = {}
    for stage in STAGES:
        summary = ok_data(await ask(caller, task_id, SUMMARY, runType=stage))
        card = ok_data(await read_as(caller, task_id, "reviewer", TASK, runType=stage))
        runs = [
            ok_data(await ask(caller, task_id, UNSUBMITTED, runType=stage))["runId"],
            ok_data(await ask_list(caller, task_id, runType=stage))["runId"],
        ]
        assert summary["runType"] == stage
        assert (summary["cycleNo"], summary["roundNo"]) == (card["cycleNo"], card["roundNo"])
        assert runs == [summary["runId"]] * 2
        found[stage] = (summary["cycleNo"], summary["roundNo"], summary["runId"])
    return found


async def test_the_run_at_four_moments_of_a_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    task = await add_ready_task(client, db, status="dry_run_in_progress")
    caller = await sign_in(client, db, "r@example.com", Role(task.id, "reviewer"))
    first = await add_trial_round(db, task.id)
    in_r1 = await _runs(caller, task.id)
    await end_round(db, task.id)
    second = await add_trial_round(db, task.id, ended=True)
    in_r2 = await _runs(caller, task.id)
    official = await add_official_run(db, task.id, round_id=second.round_id)
    await set_task(db, task.id, status="official_run_in_progress")
    in_official = await _runs(caller, task.id)
    await close_current_cycle(db, task.id)
    again_a_draft = await _runs(caller, task.id)

    nothing = (None, None, None)
    assert in_r1 == {"dry_run": (1, 1, str(first.run_id)), "official_run": nothing}
    assert in_r2 == {"dry_run": (1, 2, str(second.run_id)), "official_run": nothing}
    assert in_official == {
        "dry_run": (1, 2, str(second.run_id)),
        "official_run": (None, None, str(official.run_id)),
    }
    assert again_a_draft == {"dry_run": (2, 1, None), "official_run": nothing}


async def test_who_goes_on_is_named_by_his_own_membership(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    await add_trial_round(account_db, task.id)
    member = await member_of(account_db, task.id, "r@example.com", "reviewer")

    entry = ok_data(await ask(caller, task.id, NEXT))

    assert entry == {
        "reviewerId": str(member),
        "actionable": {"count": 0, "hasBlocked": False, "next": None},
    }
