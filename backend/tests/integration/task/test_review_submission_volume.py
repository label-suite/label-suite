"""Sending a review does not cost more in a larger run (annotation-review-submission A11).

Covers "很多單位時仍在時間上限內" of the spec review-submission: "檢查與寫入的查詢次數 MUST NOT 隨
單位的個數增加". A run of 20 items and one of 200,000, each with 40 annotators and 10 reviewers. The
seconds are measured by ``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import Asked, asked_of, read_whole, visits_of
from tests.support.review_probe import review_once
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.review_workspace import NOT_REVIEWED, SUBMISSION, UNIT, call, review_body
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

SMALL, LARGE = 20, 200_000
SPARE = 10
"""Two plans that are as good differ by a row or two, and so does a unit reviewed once more."""
OFFICIAL = {"runType": "official_run"}
WRITES = ("INSERT ", "UPDATE ", "DELETE ")
BIG = {"annotation_review_unit", "annotation_record", "task_annotation_assignment", "task_run_item"}
"""What has a row per item; no statement up to the commit may read one of these whole."""


async def _send(
    engine: AsyncEngine, browser: Browser, run: LargeReview, after: int
) -> tuple[list[Asked], list[Asked]]:
    """Send a review that leaves the unit in dispute.

    Returns:
        What the database was asked up to the last write, and to say where to go on.
    """
    told = ok_data(await call(browser, run.task_id, UNIT, unit=run.unit_id, **OFFICIAL))
    [answer] = told["answer"]["outputs"]
    kept = {name: answer[name] for name in ("outputType", "value", "bypassed", "bypassReason")}
    body = review_body(
        [kept | {"decision": "bypass", "reason": f"review {after}"}],
        told["answer"]["revision"],
        NOT_REVIEWED if after == 0 else str(after),
    )
    with asked_of(engine.sync_engine) as asked:
        sent = await call(
            browser, run.task_id, SUBMISSION, unit=run.unit_id, content=body, **OFFICIAL
        )
    assert ok_data(sent)["state"] == "disputed"
    last = max(n for n, each in enumerate(asked) if each[0].lstrip().startswith(WRITES)) + 1
    return asked[:last], asked[last:]


async def test_a_review_costs_the_same_among_twenty_items_and_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 二十萬筆都在上限內, the statements and the rows they pass.

    PostgreSQL is asked without statistics, as right after so many have submitted, and with them.
    What is looked up after the commit grows with the reviewer's own units and not with the run.
    """
    engine: AsyncEngine = app.state.engine
    people = {}
    for name in ("small", "large"):
        browser = await sign_in(client, account_db, f"{name}@example.com")
        people[name] = browser, await user_id_of(account_db, f"{name}@example.com")
    who, user_id = people["small"]
    small = await add_large_review(account_db, user_id, items=SMALL, reviewers=10)
    usual = [await _send(engine, who, small, after) for after in range(2)]
    rows = [sum(await visits_of(engine, checked)) for checked, _ in usual]
    who, user_id = people["large"]
    large = await add_large_review(account_db, user_id, items=LARGE, reviewers=10)
    try:
        for after in range(2):
            if after and engine.dialect.name == "postgresql":
                await account_db.execute(text("ANALYZE"))
                await account_db.commit()
            checked, following = await _send(engine, who, large, after)
            assert [each[0] for each in checked] == [each[0] for each in usual[after][0]]
            assert len(following) == len(usual[after][1])
            visits = await visits_of(engine, checked)
            assert sum(visits) <= rows[after] + SPARE, sorted(visits)[-3:]
            assert not await read_whole(engine, checked) & BIG
            assert "annotation_review_unit" not in await read_whole(engine, following)
    finally:
        await clear_large_review(account_db, engine, large.run_id)


async def test_the_probe_of_the_locks_settles_a_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The one number the script cannot take from outside, in both stages."""
    await sign_in(client, account_db, "probe@example.com")
    user_id = await user_id_of(account_db, "probe@example.com")
    for trial in (False, True):
        run = await add_large_review(account_db, user_id, items=SMALL, reviewers=10, trial=trial)
        for _ in range(2):
            assert (await review_once(migrated_engine))["locks held"] > 0
        await clear_large_review(account_db, migrated_engine, run.run_id)
