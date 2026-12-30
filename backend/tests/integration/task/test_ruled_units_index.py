"""Finding the units somebody ruled on takes no walk through the run (annotation-arbitration Q6).

Every reviewer's list asks for them, also when he never ruled on anything. PostgreSQL is asked with
the statistics of the run and by the plan it may keep for a prepared statement; SQLite, which counts
no rows, says which index it takes.
"""

from collections.abc import Sequence

import pytest
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.review_branch import ReviewViewer
from tests.factories.accounts import add_user
from tests.support.query_plans import Asked, asked_of, visits_of
from tests.support.review_run_volume import add_large_review
from tests.support.table_statistics import counted_by_hand

pytestmark = pytest.mark.integration

UNITS, REVIEWERS, RULED = 1_000, 10, 5
INDEX = "ix_annotation_review_unit_run_ruled_by"
UNIT = AnnotationReviewUnit.__tablename__


async def _sqlite_plan(engine: AsyncEngine, asked: Sequence[Asked]) -> str:
    async with engine.connect() as conn:
        rows = [
            row[-1]
            for statement, values in asked
            for row in await conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values)
        ]
    return "\n".join(map(str, rows))


async def test_what_he_ruled_on_is_found_without_the_rest_of_the_run(
    account_db: AsyncSession, work_engine: AsyncEngine
) -> None:
    async with counted_by_hand(work_engine):
        try:
            await _is_found(account_db, work_engine)
        finally:
            # The fixture closes the session only after the tables were cleaned, which waits for it.
            await account_db.rollback()


async def _is_found(account_db: AsyncSession, engine: AsyncEngine) -> None:
    unit = AnnotationReviewUnit
    me = await add_user(account_db, email="ruled@example.com", name="Me", plain=None)
    run = await add_large_review(account_db, me.id, items=UNITS, reviewers=REVIEWERS, settled=UNITS)
    others = select(unit.assignment_id).where(
        unit.run_id == run.run_id, unit.reviewer_membership_id != run.reviewer
    )
    some = list(await account_db.scalars(others.order_by(unit.assignment_id).limit(RULED)))
    await account_db.execute(
        update(unit)
        .where(unit.assignment_id.in_(some))
        .values(ruled_at=unit.reviewed_at, ruled_by_membership_id=run.reviewer)
        .execution_options(synchronize_session=False)
    )
    await account_db.commit()
    own = frozenset({run.reviewer})
    viewer = ReviewViewer(
        me.id, run.reviewer, own, frozenset(), on_roster=True, can_arbitrate=False
    )

    if engine.dialect.name == "postgresql":
        await account_db.execute(text("ANALYZE"))
        await account_db.commit()
    with asked_of(engine.sync_engine) as asked:
        counts = await ReviewerShareRepository(account_db).counts(viewer, run.run_id)
    await account_db.rollback()

    his = UNITS // REVIEWERS + RULED
    assert (counts.units, counts.submitted) == (his, his - RULED)
    if engine.dialect.name == "sqlite":
        assert f"USING INDEX {INDEX} (run_id=? AND ruled_by_membership_id=?)" in (
            await _sqlite_plan(engine, asked)
        )
    for generic in (False, True):
        for visits in await visits_of(engine, asked, generic=generic, tables={UNIT}):
            assert visits == his
