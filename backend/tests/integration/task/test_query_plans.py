"""What counts the rows of a statement counts all of them (#1478).

The tests of the volumes pass when no statement goes over their bound, so a statement that is left
out passes as well: the search of a reviewer's list begins with ``WITH`` and once was.
"""

import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from sqlalchemy import Integer, func, insert, literal, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment
from tests.conftest import TEST_DATABASE_URL
from tests.factories.accounts import add_user
from tests.support.query_plans import asked_of, tables_scanned, visits_of
from tests.support.review_run_volume import add_large_review

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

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


UNITS, EXCLUSIONS = "annotation_review_unit", "task_annotation_exclusion"
Plan = dict[str, Any]


def _step(kind: str, *below: Plan, parent: str = "Outer", **more: Any) -> Plan:
    """Return one step of a plan as PostgreSQL writes it."""
    return {"Node Type": kind, "Parent Relationship": parent, "Plans": [*below], **more}


def _index(**more: Any) -> Plan:
    return _step("Bitmap Index Scan", **{"Index Cond": "(run_id = '1')"} | more)


def _units(*below: Plan) -> Plan:
    """Return the units found by a bitmap, as PostgreSQL has them once it has counted."""
    return _step("Bitmap Heap Scan", *below, **{"Relation Name": UNITS})


def _per_row(how: Plan) -> Plan:
    """Return a query that is asked for each row of the step it stands below."""
    return _step("Aggregate", how, parent="SubPlan")


WHOLE_INDEX: Plan = {"Node Type": "Bitmap Index Scan", "Parent Relationship": "Outer"}
BY_KEY = _step(
    "Index Only Scan", **{"Relation Name": EXCLUSIONS, "Index Cond": "(assignment_id = u.id)"}
)
READ_WHOLE = _step("Seq Scan", **{"Relation Name": EXCLUSIONS})

PLANS: Mapping[str, tuple[Plan, set[str]]] = {
    "a narrowed bitmap": (_units(_index()), set()),
    "with a lookup by key for each row": (_units(_index(), _per_row(BY_KEY)), set()),
    "with a table read whole for each row": (_units(_index(), _per_row(READ_WHOLE)), {EXCLUSIONS}),
    "a bitmap of a whole index": (_units(WHOLE_INDEX), {UNITS}),
    "of a whole index with a lookup": (_units(WHOLE_INDEX, _per_row(BY_KEY)), {UNITS}),
    "of two indexes": (_units(_step("BitmapAnd", _index(), _index())), set()),
    "of two, one of them whole": (_units(_step("BitmapOr", _index(), WHOLE_INDEX)), {UNITS}),
    "both read whole": (_units(WHOLE_INDEX, _per_row(READ_WHOLE)), {UNITS, EXCLUSIONS}),
}


@pytest.mark.parametrize("case", PLANS)
def test_a_bitmap_is_judged_by_its_index_and_a_query_per_row_by_itself(case: str) -> None:
    """What is asked for each row stands beside the index in the plan and once hid it (#1479)."""
    plan, whole = PLANS[case]

    assert tables_scanned(plan) == whole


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
