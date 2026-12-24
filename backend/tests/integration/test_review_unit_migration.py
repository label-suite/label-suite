"""The revision that adds the review tables, ``e5a8c1d74f20`` (annotation-review-assignment D9).

Covers the spec ``database-migration`` on SQLite and PostgreSQL. The tests start at the revision
below, whatever that is, so this one can be re-parented. PostgreSQL runs share one database, so
every test starts with ``downgrade base`` and ends with the rows deleted and ``upgrade head``.
Interrupted runs on SQLite are in ``test_review_unit_migration_resume.py``.
"""

from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, func, inspect, select, table
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import alembic_config, run_alembic
from tests.integration.conftest import clear_accounts
from tests.integration.review_rows import REVIEW_TABLES
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVIEW_REVISION = "e5a8c1d74f20"
NAMES = {
    "annotation_review_unit": {
        "pk_annotation_review_unit",
        "fk_annotation_review_unit_assignment",
        "fk_annotation_review_unit_reviewer_membership",
        "ix_annotation_review_unit_run_reviewer_version",
        "ck_annotation_review_unit_review_version_nonnegative",
        "ck_annotation_review_unit_reviewed_has_reviewer",
        "ck_annotation_review_unit_reviewed_has_time",
        "ck_annotation_review_unit_settled_was_reviewed",
    },
    "annotation_review_draft": {
        "pk_annotation_review_draft",
        "fk_annotation_review_draft_unit",
        "fk_annotation_review_draft_reviewer_membership",
        "ix_annotation_review_draft_unit_reviewer_valid",
        "ck_annotation_review_draft_version_positive",
    },
    "annotation_review_submission_revision": {
        "pk_annotation_review_submission_revision",
        "fk_annotation_review_submission_revision_unit",
        "uq_annotation_review_submission_revision_unit_version",
        "ck_annotation_review_submission_revision_version_positive",
        "ck_annotation_review_submission_revision_answer_version_valid",
    },
}


def below() -> str:
    """Return the revision right below the one under test."""
    revision = ScriptDirectory.from_config(alembic_config()).get_revision(REVIEW_REVISION)
    assert revision is not None and isinstance(revision.down_revision, str)
    return revision.down_revision


@pytest.fixture
async def review_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty right below the revision; leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", below())
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the constraint and index names of every table."""
    inspector = inspect(connection)
    shapes: dict[str, Any] = {}
    for name in inspector.get_table_names():
        items: list[Any] = [
            inspector.get_pk_constraint(name),
            *inspector.get_foreign_keys(name),
            *inspector.get_unique_constraints(name),
            *inspector.get_check_constraints(name),
            *(i for i in inspector.get_indexes(name) if "duplicates_constraint" not in i),
        ]
        columns = [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)]
        shapes[name] = (columns, {item["name"] for item in items})
    return shapes


async def _structure(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes)


async def test_the_three_tables_come_empty_and_go_without_a_trace(
    review_engine: AsyncEngine,
) -> None:
    """Scenario: 升到最新後有三張審核的表."""
    before = await _structure(review_engine)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)
    upgraded = await _structure(review_engine)
    async with review_engine.connect() as conn:
        counts = [
            (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()
            for name in sorted(REVIEW_TABLES)
        ]
    await run_alembic(review_engine, "downgrade", below())
    downgraded = await _structure(review_engine)
    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    assert {name: upgraded[name][1] for name in REVIEW_TABLES} == NAMES
    assert counts == [0, 0, 0]
    assert {name: shape for name, shape in upgraded.items() if name not in REVIEW_TABLES} == before
    assert downgraded == before
    assert await _structure(review_engine) == upgraded
