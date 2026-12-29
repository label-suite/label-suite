"""The revision that counts the disputed items of a review, up and down (#1229).

Spec ``database-migration`` 「審核修訂的爭議項個數可升可降」, with real rows on both databases.
PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends at an
empty head.
"""

from collections.abc import AsyncIterator, Mapping
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Integer, column, delete, func, inspect, select, table, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.review_rows import add_reviewer, revision_row, store, unit_row
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVISION = "9c1e5b7a3d42"
BEFORE = "b7e2c94d1a60"
TABLE = "annotation_review_submission_revision"
REVIEWS = table(TABLE, column("version", Integer), column("dispute_count", Integer))
VERSION = table("alembic_version", column("version_num"))


def test_there_is_one_head_and_the_revision_sits_on_the_single_annotator() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision below, and leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


def _shape(connection: Connection) -> dict[str, Any]:
    """Return the columns of every table and the names of everything else on them."""
    inspector = inspect(connection)
    found: dict[str, Any] = {}
    for name in inspector.get_table_names():
        named = [
            *inspector.get_foreign_keys(name),
            *inspector.get_unique_constraints(name),
            *inspector.get_check_constraints(name),
            *inspector.get_indexes(name),
        ]
        columns = {
            each["name"]: (str(each["type"]), each["nullable"])
            for each in inspector.get_columns(name)
        }
        found[name] = (columns, sorted(str(each["name"]) for each in named))
    return found


async def _shapes(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shape)


async def _reviewed(engine: AsyncEngine, **review: Any) -> WorkChain:
    """Write a unit in dispute with the review that was sent."""
    chain = await write_chain(engine, "dispute-count@example.test", dataset=True)
    reviewer = await add_reviewer(engine, chain.scope, "reviewer@example.test")
    unit = unit_row(chain, reviewer_membership_id=reviewer, review_version=1, reviewed_at=WHEN)
    await store(engine, "annotation_review_unit", unit)
    await store(engine, TABLE, revision_row(chain, **review))
    return chain


async def _counts(engine: AsyncEngine) -> list[int]:
    async with engine.connect() as conn:
        return list(await conn.scalars(select(REVIEWS.c.dispute_count).order_by("version")))


def _without_the_count(shapes: Mapping[str, Any]) -> dict[str, Any]:
    columns, named = shapes[TABLE]
    kept = {name: each for name, each in columns.items() if name != "dispute_count"}
    return {**shapes, TABLE: (kept, named)}


async def test_the_count_comes_and_goes_and_nothing_else_changes(engine: AsyncEngine) -> None:
    """Scenario: 升到最新後有個數."""
    before = await _shapes(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await _shapes(engine)
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await _shapes(engine)
    await run_alembic(engine, "upgrade", REVISION)

    assert upgraded[TABLE][0]["dispute_count"] == ("INTEGER", False)
    assert _without_the_count(upgraded) == before
    assert downgraded == before
    assert await _shapes(engine) == upgraded


async def test_reviews_can_still_only_be_added(engine: AsyncEngine) -> None:
    """Scenario: 升到最新後有個數: a stored review is neither changed nor deleted."""
    await run_alembic(engine, "upgrade", REVISION)
    chain = await _reviewed(engine, dispute_count=2)

    for statement in (update(REVIEWS).values(dispute_count=0), delete(REVIEWS)):
        with pytest.raises(IntegrityError, match="append-only"):
            async with engine.begin() as conn:
                await conn.execute(statement)
    if engine.dialect.name == "sqlite":
        with pytest.raises(IntegrityError, match="append-only"):
            await store(engine, TABLE, revision_row(chain, dispute_count=0))
    await store(engine, TABLE, revision_row(chain, 2, dispute_count=0))

    assert await _counts(engine) == [2, 0]


async def test_a_review_of_before_counts_none(engine: AsyncEngine) -> None:
    """Nothing could send one yet; a row that is there all the same does not stop the step."""
    await _reviewed(engine)

    await run_alembic(engine, "upgrade", REVISION)

    assert await _counts(engine) == [0]


async def test_a_stored_review_stops_the_way_back(engine: AsyncEngine) -> None:
    """Scenario: 有審核內容時拒絕降版."""
    await run_alembic(engine, "upgrade", REVISION)
    await _reviewed(engine, dispute_count=2)
    before = await _shapes(engine)

    with pytest.raises(RuntimeError, match=r"1 review\(s\) are stored"):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await _shapes(engine) == before
    assert await _counts(engine) == [2]
    async with engine.connect() as conn:
        assert (await conn.execute(select(VERSION))).scalars().all() == [REVISION]
        assert await conn.scalar(select(func.count()).select_from(REVIEWS)) == 1
