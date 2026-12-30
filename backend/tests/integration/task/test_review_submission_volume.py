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
from tests.support.query_plans import (
    Asked,
    asked_around_commit,
    read_whole,
    run_walked_per_row,
    visits_of,
)
from tests.support.review_probe import review_once
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.review_workspace import NOT_REVIEWED, SUBMISSION, UNIT, call, review_body
from tests.support.task_list import sign_in, user_id_of

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

SMALL, LARGE = 20, 200_000
SPARE = 10
"""Two plans that are as good differ by a row or two, and so does a unit reviewed once more."""
COUNTS = 2
"""The statements that count the slots and the units of a dry run, to see whether it is over."""
MOST = 2 * 3 * (LARGE + SMALL)
"""What one of those may look at: slots and records once each, or once by each of the three
processes PostgreSQL shares the work among. Once per slot would be 40,000,000,000."""
BIG = {"annotation_review_unit", "annotation_record", "task_annotation_assignment", "task_run_item"}
"""What has a row per item; no other statement up to the commit may read one of these whole."""


async def _send(
    engine: AsyncEngine, browser: Browser, run: LargeReview, after: int
) -> tuple[list[Asked], list[Asked]]:
    """Send a review that leaves the unit in dispute.

    Returns:
        What the database was asked up to the commit, and after it to say where to go on.
    """
    stage = {"runType": run.run_type}
    told = ok_data(await call(browser, run.task_id, UNIT, unit=run.unit_id, **stage))
    [answer] = told["answer"]["outputs"]
    kept = {name: answer[name] for name in ("outputType", "value", "bypassed", "bypassReason")}
    body = review_body(
        [kept | {"decision": "bypass", "reason": f"review {after}"}],
        told["answer"]["revision"],
        NOT_REVIEWED if after == 0 else str(after),
    )
    with asked_around_commit(engine.sync_engine) as (checked, following):
        sent = await call(browser, run.task_id, SUBMISSION, unit=run.unit_id, content=body, **stage)
    assert ok_data(sent)["state"] == "disputed"
    return checked, following


async def _walked(engine: AsyncEngine, asked: list[Asked]) -> list[str]:
    """Return the statements for which SQLite goes through the run again for each row."""
    if engine.dialect.name != "sqlite":
        return []
    async with engine.connect() as conn:
        return [each[0] for each in asked if await conn.run_sync(run_walked_per_row, each)]


async def _costs_as_little(
    engine: AsyncEngine,
    checked: list[Asked],
    following: list[Asked],
    rows: list[float],
    *,
    trial: bool,
) -> None:
    """Compare what a review of the large run looked at with ``rows``, those of the small one."""
    for generic in (False, True):
        visits = await visits_of(engine, checked, generic=generic)
        grown = [seen for seen, before in zip(visits, rows, strict=True) if seen > before + SPARE]
        assert len(grown) <= (COUNTS if trial else 0), grown
        assert max(grown, default=0) <= MOST
    if not trial:
        assert not await read_whole(engine, checked) & BIG
    assert await _walked(engine, checked + following) == []
    assert "annotation_review_unit" not in await read_whole(engine, following)


@pytest.mark.parametrize("trial", [False, True], ids=["official run", "dry run"])
async def test_a_review_costs_the_same_among_twenty_items_and_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, trial: bool
) -> None:
    """Scenario: 二十萬筆都在上限內, the statements and the rows they pass.

    PostgreSQL is asked with statistics from before the large run, and with those of it,
    and by plans made with and without the values. In a dry run two statements count the run and
    go through it once. What is looked up after the commit grows with the reviewer's own units.
    """
    engine: AsyncEngine = app.state.engine
    people = {}
    for name in ("small", "large"):
        browser = await sign_in(client, account_db, f"{name}@example.com")
        people[name] = browser, await user_id_of(account_db, f"{name}@example.com")
    who, user_id = people["small"]
    small = await add_large_review(account_db, user_id, items=SMALL, reviewers=10, trial=trial)
    usual = [await _send(engine, who, small, after) for after in range(2)]
    rows = [await visits_of(engine, checked) for checked, _ in usual]
    if engine.dialect.name == "postgresql":
        await account_db.execute(text("ANALYZE"))
        await account_db.commit()
    who, user_id = people["large"]
    large = await add_large_review(account_db, user_id, items=LARGE, reviewers=10, trial=trial)
    try:
        for after in range(2):
            if after and engine.dialect.name == "postgresql":
                await account_db.execute(text("ANALYZE"))
                await account_db.commit()
            checked, following = await _send(engine, who, large, after)
            assert [each[0] for each in checked] == [each[0] for each in usual[after][0]]
            assert len(following) == len(usual[after][1])
            await _costs_as_little(engine, checked, following, rows[after], trial=trial)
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
