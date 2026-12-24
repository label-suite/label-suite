"""Integration tests for the guideline confirmation revision (annotation-workspace-instructions).

Covers the scenarios of the spec ``database-migration`` requirement "說明確認紀錄表在兩種資料庫上
可升可降": the head has the empty table, it can be stepped down and up again, and the database
holds one row per account and version and keeps what a row points at. PostgreSQL runs share one
database, so every test starts with ``downgrade base`` and ends with the rows deleted and
``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import (
    Connection,
    Select,
    delete,
    func,
    insert,
    inspect,
    literal_column,
    select,
    table,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.modules.account.models import User
from app.modules.task.models import TaskGuidelineConfirmation, TaskGuidelineVersion
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import write_user

pytestmark = pytest.mark.integration

EXPIRY_REVISION = "c3f1a9d07e52"
CONFIRMATION_REVISION = "d8b4f6a21c95"
TABLE = "task_guideline_confirmation"
COLUMNS = ["id", "user_id", "guideline_version_id", "confirmed_at"]
CONSTRAINT_NAMES = {
    "pk_task_guideline_confirmation",
    "uq_task_guideline_confirmation_user_id_guideline_version_id",
    "fk_task_guideline_confirmation_user_id_users",
    "fk_task_guideline_confirmation_guideline_version",
}


def test_the_revision_sits_on_the_invitation_expiry() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(CONFIRMATION_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == EXPIRY_REVISION


@pytest.fixture
async def confirmation_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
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
            *inspector.get_indexes(name),
        ]
        shapes[name] = (
            [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)],
            {item["name"] for item in items},
        )
    return shapes


async def _rows(conn: AsyncConnection) -> dict[str, set[str]]:
    """Return every row of every other table as text, so two readings compare equal.

    The columns are the database's own, because the models may be ahead of the revision.
    """
    names = await conn.run_sync(lambda sync: inspect(sync).get_table_names())
    found: dict[str, set[str]] = {}
    for name in names:
        if name not in (TABLE, "alembic_version"):
            whole: Select[Any] = select(literal_column("*")).select_from(table(name))
            found[name] = {str(tuple(row)) for row in await conn.execute(whole)}
    return found


def confirmation_row(chain: WorkChain, **overrides: Any) -> dict[str, Any]:
    """Return a complete, valid confirmation of the chain's guideline version."""
    return {
        "id": uuid.uuid4(),
        "user_id": chain.scope.user_id,
        "guideline_version_id": chain.scope.guideline_version_id,
        "confirmed_at": WHEN,
    } | overrides


async def _write(engine: AsyncEngine, row: dict[str, Any]) -> None:
    async with engine.begin() as conn:
        await conn.execute(insert(TaskGuidelineConfirmation), [row])


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return (
            await conn.execute(select(func.count()).select_from(TaskGuidelineConfirmation))
        ).scalar_one()


async def test_head_adds_the_empty_table_and_changes_nothing_else(
    confirmation_engine: AsyncEngine,
) -> None:
    """Scenario: 升到最新後有說明確認紀錄表且沒有資料."""
    await write_chain(confirmation_engine, "confirmation-up@example.test", dataset=True)
    await run_alembic(confirmation_engine, "downgrade", EXPIRY_REVISION)
    async with confirmation_engine.connect() as conn:
        shapes, rows = await conn.run_sync(_shapes), await _rows(conn)
    await run_alembic(confirmation_engine, "upgrade", CONFIRMATION_REVISION)
    async with confirmation_engine.connect() as conn:
        after, rows_after = await conn.run_sync(_shapes), await _rows(conn)

    assert TABLE not in shapes
    columns, names = after.pop(TABLE)
    assert [name for name, _, _ in columns] == COLUMNS
    assert [name for name, _, nullable in columns if nullable] == []
    assert names == CONSTRAINT_NAMES
    assert await _count(confirmation_engine) == 0
    assert after == shapes
    assert rows_after == rows
    assert len(rows["task_guideline_version"]) == 1


async def test_stepping_down_drops_only_the_table_and_up_restores_it_empty(
    confirmation_engine: AsyncEngine,
) -> None:
    """Scenario: 說明確認紀錄表可以還原再升級: the confirmations are lost, nothing else."""
    chain = await write_chain(confirmation_engine, "confirmation-down@example.test", dataset=True)
    await _write(confirmation_engine, confirmation_row(chain))
    await run_alembic(confirmation_engine, "downgrade", CONFIRMATION_REVISION)
    async with confirmation_engine.connect() as conn:
        shapes, rows = await conn.run_sync(_shapes), await _rows(conn)

    await run_alembic(confirmation_engine, "downgrade", EXPIRY_REVISION)
    async with confirmation_engine.connect() as conn:
        downgraded, rows_down = await conn.run_sync(_shapes), await _rows(conn)
    await run_alembic(confirmation_engine, "upgrade", CONFIRMATION_REVISION)
    async with confirmation_engine.connect() as conn:
        again = await conn.run_sync(_shapes)

    assert downgraded == {name: shape for name, shape in shapes.items() if name != TABLE}
    assert rows_down == rows
    assert again == shapes
    assert await _count(confirmation_engine) == 0


async def test_one_row_per_account_and_version_which_holds_both(
    confirmation_engine: AsyncEngine,
) -> None:
    """Scenario: 一個帳號一版只有一列."""
    chain = await write_chain(confirmation_engine, "confirmation-one@example.test", dataset=True)
    await _write(confirmation_engine, confirmation_row(chain))

    with pytest.raises(IntegrityError):
        await _write(confirmation_engine, confirmation_row(chain))
    for missing in ({"user_id": uuid.uuid4()}, {"guideline_version_id": uuid.uuid4()}):
        with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
            await _write(confirmation_engine, confirmation_row(chain, **missing))
    assert await _count(confirmation_engine) == 1


async def test_what_a_confirmation_points_at_cannot_be_deleted(
    confirmation_engine: AsyncEngine,
) -> None:
    """Scenario: 一個帳號一版只有一列, the other half: nothing but the confirmation holds them."""
    chain = await write_chain(confirmation_engine, "confirmation-held@example.test", dataset=True)
    reader = await write_user(confirmation_engine, "confirmation-reader@example.test")
    version = uuid.uuid4()
    async with confirmation_engine.begin() as conn:
        first = TaskGuidelineVersion.id == chain.scope.guideline_version_id
        stored = (await conn.execute(select(TaskGuidelineVersion.__table__).where(first))).one()
        copy = {**stored._mapping, "id": version, "version_no": 2}
        await conn.execute(insert(TaskGuidelineVersion), [copy])
    await _write(
        confirmation_engine,
        confirmation_row(chain, user_id=reader, guideline_version_id=version),
    )

    for model, row_id in ((TaskGuidelineVersion, version), (User, reader)):
        with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
            async with confirmation_engine.begin() as conn:
                await conn.execute(delete(model).where(model.id == row_id))
