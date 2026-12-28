"""Opening a unit does not cost more in a larger run (design D9).

Covers "開一個單位的工作不隨執行變大" of the spec review-workspace-access.

A run of 20 items and one of 200,000, each with 40 annotators and 10 reviewers. The seconds are
measured by hand with ``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import Asked, asked_of, rows_visited, whole_tables
from tests.support.review_run_volume import LargeReview, add_large_review
from tests.support.review_workspace import (
    DRAFT,
    FRAME,
    UNIT,
    UNITS,
    call,
    decision,
    draft_body,
)
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

SMALL, LARGE = 20, 200_000
SPARE = 10
"""Two plans that are as good differ by a row or two, and so do adding and changing a draft."""
UNKNOWN = 1_000
PASSES = 3
"""How often a statement may go through ``UNKNOWN``; once per unit would be 50 to 100 times."""
OFFICIAL = {"runType": "official_run"}


async def _open(browser: Browser, run: LargeReview) -> None:
    told = ok_data(await call(browser, run.task_id, UNIT, unit=run.unit_id, **OFFICIAL))
    assert told["branch"] == "reviewable"


async def _save(browser: Browser, run: LargeReview) -> None:
    """Save a first draft, or change the one there is; the unit is read before."""
    told = ok_data(await call(browser, run.task_id, UNIT, unit=run.unit_id, **OFFICIAL))
    body = draft_body([decision(reason="", chosen="accept")], told["draft"]["revision"])
    ok_data(await call(browser, run.task_id, DRAFT, unit=run.unit_id, content=body, **OFFICIAL))


async def _open_frame(browser: Browser, run: LargeReview) -> None:
    for address in ({}, {"datasetItemId": str(run.item_id), "annotatorId": str(run.annotator)}):
        ok_data(await call(browser, run.task_id, FRAME, **address, **OFFICIAL))


async def _list(browser: Browser, run: LargeReview) -> None:
    first = ok_data(await call(browser, run.task_id, UNITS, limit=50, **OFFICIAL))
    last = max(first["total"] - 50, 0)
    ok_data(await call(browser, run.task_id, UNITS, limit=50, offset=last, **OFFICIAL))


type Use = Callable[[Browser, LargeReview], Awaitable[None]]
NARROW: dict[str, Use] = {"open": _open, "save": _save}
"""What must not grow at all."""
WIDE: dict[str, Use] = {"frame": _open_frame, "column": _list}
"""What grows with his own units, and must not read those of everybody."""
TINY = {AnnotationReviewDraft.__tablename__, TaskAnnotationExclusion.__tablename__}
"""One draft and no exclusion are there, so reading these whole is right; ``test_review_plans.py``
shows that their indexes can be used."""


async def _asked(engine: AsyncEngine, browser: Browser, run: LargeReview, use: Use) -> list[Asked]:
    with asked_of(engine.sync_engine) as asked:
        await use(browser, run)
    return list(asked)


async def _visits(engine: AsyncEngine, asked: list[Asked]) -> list[float]:
    """Return how many rows each ``SELECT`` looks at; SQLite does not count them."""
    if engine.dialect.name == "sqlite":
        return []
    async with engine.connect() as conn:
        return [
            await conn.run_sync(rows_visited, each) for each in asked if each[0].startswith("SEL")
        ]


async def _read_whole(engine: AsyncEngine, asked: list[Asked]) -> set[str]:
    """Return the tables a statement reads from end to end, as the database plans by itself."""

    def whole(conn: Any, each: Asked) -> set[str]:
        return whole_tables(conn, each, choosing_freely=True)

    found: set[str] = set()
    async with engine.connect() as conn:
        for each in asked:
            found |= await conn.run_sync(whole, each)
    return found


async def _clear(db: AsyncSession, engine: AsyncEngine, run_id: uuid.UUID) -> None:
    """Take the large run's rows away, so that emptying the database does not take minutes.

    For each slot that is deleted PostgreSQL looks for its records, and without this it would pass
    all those that were deleted a moment ago.
    """
    for model in (AnnotationReviewDraft, AnnotationReviewUnit, AnnotationRecord):
        await db.execute(delete(model).where(model.run_id == run_id))
    await db.commit()
    if engine.dialect.name == "postgresql":
        async with engine.connect() as conn:
            alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
            for name in ("annotation_review_draft", "annotation_review_unit", "annotation_record"):
                await alone.execute(text(f"VACUUM {name}"))


async def test_a_unit_costs_the_same_among_twenty_items_and_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 小的與大的執行做一樣多, and nothing reads all units of a run.

    PostgreSQL is asked twice: without statistics, as right after so many have submitted, and with
    them. A small table it reads whole, which is less work than the same through an index; so the
    large run may never make it look at more rows than the small one did, but for a few.
    """
    engine: AsyncEngine = app.state.engine
    small_who = await sign_in(client, account_db, "small@example.com")
    large_who = await sign_in(client, account_db, "large@example.com")
    small = await add_large_review(
        account_db, await user_id_of(account_db, "small@example.com"), items=SMALL, reviewers=10
    )
    usual = {name: await _asked(engine, small_who, small, use) for name, use in NARROW.items()}
    rows = {name: await _visits(engine, asked) for name, asked in usual.items()}
    large = await add_large_review(
        account_db, await user_id_of(account_db, "large@example.com"), items=LARGE, reviewers=10
    )
    try:
        for with_statistics in (False, True):
            if with_statistics and engine.dialect.name == "postgresql":
                await account_db.execute(text("ANALYZE"))
                await account_db.commit()
            for name, use in NARROW.items():
                asked = await _asked(engine, large_who, large, use)
                again = with_statistics and name == "save"
                if not again:  # The second save changes a draft and the first one adds it.
                    assert [each[0] for each in asked] == [each[0] for each in usual[name]]
                visits = await _visits(engine, asked)
                assert sum(visits) <= sum(rows[name]) + SPARE, (
                    name,
                    sorted(visits)[-3:],
                )
                assert await _read_whole(engine, asked) <= TINY
            for use in WIDE.values():
                asked = await _asked(engine, large_who, large, use)
                assert "annotation_review_unit" not in await _read_whole(engine, asked)
    finally:
        await _clear(account_db, engine, large.run_id)


async def _held_himself(db: AsyncSession, run: LargeReview, user_id: uuid.UUID) -> None:
    """Let the reviewer hold the slots of his units, as an annotator he no longer is.

    What he still has to annotate is then looked up for every unit down to its record.
    """
    old = await add_membership(
        db, task_id=run.task_id, user_id=user_id, membership_status="removed"
    )
    unit = AnnotationReviewUnit
    his = select(unit.assignment_id).where(unit.reviewer_membership_id == run.reviewer)
    slot = TaskAnnotationAssignment
    await db.execute(
        update(slot)
        .where(slot.id.in_(his))
        .values(assignee_membership_id=old.id)
        .execution_options(synchronize_session=False)
    )
    await db.commit()


async def test_a_run_the_statistics_do_not_know_yet_is_not_read_per_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """A run counts as almost empty until PostgreSQL has looked again, which can take long.

    It then takes any index that begins with the run to be as good as the whole key, and a join to
    be as good as looking one row up. Neither may be left to it. SQLite counts no rows.
    """
    engine: AsyncEngine = app.state.engine
    await sign_in(client, account_db, "before@example.com")
    who = await sign_in(client, account_db, "after@example.com")
    before, after = [
        await user_id_of(account_db, f"{name}@example.com") for name in ("before", "after")
    ]
    await add_large_review(account_db, before, items=UNKNOWN, reviewers=10)
    await account_db.execute(text("ANALYZE"))
    await account_db.commit()
    run = await add_large_review(account_db, after, items=UNKNOWN, reviewers=10)
    await _held_himself(account_db, run, after)

    for name, use in NARROW.items():
        visits = await _visits(engine, await _asked(engine, who, run, use))
        assert max(visits, default=0) < 100, (name, sorted(visits)[-3:])
    for name, use in WIDE.items():
        visits = await _visits(engine, await _asked(engine, who, run, use))
        assert max(visits, default=0) <= PASSES * UNKNOWN, (name, sorted(visits)[-3:])
