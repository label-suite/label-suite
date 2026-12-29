"""What counts the rows of a statement counts all of them (#1478).

The tests of the volumes pass when no statement goes over their bound, so a statement that is left
out passes as well: the search of a reviewer's list begins with ``WITH`` and once was.
"""

import uuid

import pytest
from sqlalchemy import Integer, func, insert, literal, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment
from tests.conftest import TEST_DATABASE_URL
from tests.factories.accounts import add_user
from tests.support.query_plans import asked_of, visits_of
from tests.support.review_run_volume import add_large_review

pytestmark = pytest.mark.integration

ITEMS = 1_000


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_what_is_looked_up_inside_a_named_part_counts(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """One that goes through the run for each of 100 units, and one that uses the whole key."""
    user = await add_user(account_db)
    run = await add_large_review(account_db, user.id, items=ITEMS, reviewers=10)
    await account_db.execute(text("ANALYZE"))
    await account_db.commit()
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    # A sum of its own keeps the index from answering by the key alone.
    walk = select(func.count()).where(slot.task_run_id == unit.run_id, slot.slot_no + 0 > 0)
    look_up = select(func.count()).where(slot.id == unit.assignment_id)

    async with AsyncSession(migrated_engine) as db:
        with asked_of(migrated_engine.sync_engine) as asked:
            for each in (walk, look_up):
                share = (
                    select(each.correlate(unit).scalar_subquery().label("found"))
                    .where(unit.run_id == run.run_id, unit.reviewer_membership_id == run.reviewer)
                    .cte("share")
                    .prefix_with("MATERIALIZED")
                )
                await db.execute(select(func.sum(share.c.found)))

    assert [each[0].split()[0] for each in asked] == ["WITH", "WITH"]
    for generic in (False, True):
        walked, looked_up = await visits_of(migrated_engine, asked, generic=generic)
        assert walked >= 100 * ITEMS
        assert looked_up <= 3 * ITEMS


async def test_a_kind_of_statement_nobody_thought_of_fails(migrated_engine: AsyncEngine) -> None:
    async with migrated_engine.connect() as conn:
        with pytest.raises(AssertionError, match="nobody looks at: VALUES"):
            with asked_of(migrated_engine.sync_engine):
                await conn.exec_driver_sql("VALUES (1)")


async def test_rows_that_are_selected_and_added_are_looked_for(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """What is collected is the selection: asked again, it adds nothing."""
    slot, unit = TaskAnnotationAssignment, AnnotationReviewUnit
    columns = ["assignment_id", "task_id", "run_id", "dataset_item_id", "review_version"]
    own = select(
        slot.id, slot.task_id, slot.task_run_id, slot.dataset_item_id, literal(0, Integer())
    ).where(slot.id == uuid.uuid4())

    with asked_of(migrated_engine.sync_engine) as asked:
        added = insert(unit).from_select(columns, own).returning(unit.assignment_id)
        assert (await account_db.scalars(added)).all() == []

    [(statement, values)] = asked
    assert statement.startswith("SELECT")
    assert "RETURNING" not in statement
    async with migrated_engine.connect() as conn:
        assert (await conn.exec_driver_sql(statement, values)).all() == []


async def test_what_reads_and_what_changes_rows_is_collected(
    migrated_engine: AsyncEngine,
) -> None:
    with asked_of(migrated_engine.sync_engine) as asked:
        async with migrated_engine.connect() as conn:
            for each in (
                "SELECT 1",
                "WITH one AS (SELECT 1) SELECT * FROM one",
                "UPDATE users SET name = 'x' WHERE 1 = 0",
                "DELETE FROM users WHERE 1 = 0",
            ):
                await conn.exec_driver_sql(each)
            await conn.rollback()

    assert [each[0].split()[0] for each in asked] == ["SELECT", "WITH", "UPDATE", "DELETE"]
