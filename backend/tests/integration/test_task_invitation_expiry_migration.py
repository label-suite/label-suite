"""Integration tests for the invitation expiry revision ``c3f1a9d07e52`` (invitation-expiry).

The revision adds the nullable ``task_member_invitation.resent_at`` and the table
``task_member_invitation_trace``, and changes no existing row: an invitation sent before it
keeps its values, so it is valid from the time it was sent. The tests go down to whatever
revision lies below, so the revision can be re-parented. PostgreSQL runs share one database, so
every test starts with ``downgrade base`` and ends with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import (
    CHAR,
    Connection,
    DateTime,
    String,
    Uuid,
    column,
    insert,
    inspect,
    select,
    table,
)
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, write_scope
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

EXPIRY_REVISION = "c3f1a9d07e52"
TRACE = "task_member_invitation_trace"
WHEN_TYPE = DateTime(timezone=True)

_INVITATIONS = table(
    "task_member_invitation",
    column("id", Uuid),
    column("task_id", Uuid),
    column("email", String),
    column("task_role", String),
    column("token_hash", CHAR(64)),
    column("invited_by_user_id", Uuid),
    column("created_at", WHEN_TYPE),
)
"""The invitation table as the revision below leaves it."""

_RESENT_AT = select(table("task_member_invitation", column("resent_at", WHEN_TYPE)))

_TRACES = table(
    TRACE,
    column("token_hash", CHAR(64)),
    column("task_id", Uuid),
    column("task_role", String),
    column("outcome", String),
)


def _below() -> str:
    """Return the revision right below the one under test."""
    revision = ScriptDirectory.from_config(alembic_config()).get_revision(EXPIRY_REVISION)
    assert revision is not None and isinstance(revision.down_revision, str)
    return revision.down_revision


@pytest.fixture
async def expiry_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database right below the revision and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", _below())
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and every constraint and index of every table."""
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
            {c["name"]: (str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)},
            {item["name"] for item in items},
        )
    return shapes


async def _read(engine: AsyncEngine, statement: Any) -> list[tuple[Any, ...]]:
    async with engine.connect() as conn:
        return [tuple(row) for row in await conn.execute(statement)]


async def _structure(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes)


async def test_the_round_trip_keeps_the_invitations_that_are_there(
    expiry_engine: AsyncEngine,
) -> None:
    """Scenario: 規則實施前寄出的邀請從原本的時間算 (the rows; the list reads them elsewhere)."""
    scope = await write_scope(expiry_engine, "expiry-migration@example.test")
    async with expiry_engine.begin() as conn:
        await conn.execute(
            insert(_INVITATIONS),
            [
                {
                    "id": uuid.uuid4(),
                    "task_id": scope.task_id,
                    "email": f"invitee-{role}@example.test",
                    "task_role": role,
                    "token_hash": uuid.uuid4().hex * 2,
                    "invited_by_user_id": scope.user_id,
                    "created_at": WHEN,
                }
                for role in ("reviewer", "annotator")
            ],
        )
    below = await _structure(expiry_engine)
    invitations = select(_INVITATIONS).order_by(_INVITATIONS.c.id)
    before = await _read(expiry_engine, invitations)

    await run_alembic(expiry_engine, "upgrade", EXPIRY_REVISION)
    upgraded = await _structure(expiry_engine)
    assert await _read(expiry_engine, invitations) == before
    assert await _read(expiry_engine, _RESENT_AT) == [(None,), (None,)]
    assert await _read(expiry_engine, select(_TRACES)) == []
    async with expiry_engine.begin() as conn:
        await conn.execute(
            insert(_TRACES).values(
                token_hash="a" * 64, task_id=scope.task_id, task_role="reviewer", outcome="removed"
            )
        )

    await run_alembic(expiry_engine, "downgrade", _below())
    assert await _structure(expiry_engine) == below
    assert await _read(expiry_engine, invitations) == before

    await run_alembic(expiry_engine, "upgrade", EXPIRY_REVISION)
    assert await _structure(expiry_engine) == upgraded
    assert await _read(expiry_engine, invitations) == before
    assert await _read(expiry_engine, _RESENT_AT) == [(None,), (None,)]
    assert await _read(expiry_engine, select(_TRACES)) == []


async def test_the_upgrade_adds_one_column_and_one_table(expiry_engine: AsyncEngine) -> None:
    below = await _structure(expiry_engine)

    await run_alembic(expiry_engine, "upgrade", EXPIRY_REVISION)
    after = await _structure(expiry_engine)

    trace_columns, trace_names = after.pop(TRACE)
    assert {name: nullable for name, (_, nullable) in trace_columns.items()} == dict.fromkeys(
        ("token_hash", "task_id", "task_role", "outcome"), False
    )
    assert trace_names == {
        "pk_task_member_invitation_trace",
        "fk_task_member_invitation_trace_task_id_task",
        "ck_task_member_invitation_trace_task_role_allowed",
        "ck_task_member_invitation_trace_outcome_allowed",
    }
    columns, _ = after["task_member_invitation"]
    _, nullable = columns.pop("resent_at")
    assert nullable is True
    assert after == below
