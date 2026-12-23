"""Integration tests for the annotation history revision (annotation-history D5, D8).

Covers the spec ``database-migration`` requirements "標記歷程表的耗時、索引與只能追加的保護可升可降"
and "有不成對的耗時時拒絕降版". The interrupted runs on SQLite are in
``test_annotation_history_migration_resume.py``.

PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends
with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, delete, insert, inspect, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine
from sqlalchemy.sql import ClauseElement

from app.modules.task.models import AnnotationHistoryEvent
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, WorkChain, history_row, write_chain
from tests.integration.conftest import clear_accounts
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

EXCLUSION_REVISION = "a7d3e5f1b208"
HISTORY_REVISION = "b4e8d1c60a27"
TABLE = AnnotationHistoryEvent.__tablename__
PAIR_CHECK = "ck_annotation_history_event_lead_time_pair"
SESSION_INDEX = "ix_annotation_history_event_account_session_id"
MEASURED = {"started_at": WHEN, "lead_time_ms": 60_000}


def test_the_revision_sits_on_the_exclusion_revision() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(HISTORY_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == EXCLUSION_REVISION


@pytest.fixture
async def history_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _plain(item: Any) -> Any:
    """Return a reflected constraint or index whose SQL parts compare by their text."""
    if isinstance(item, dict):
        return {key: _plain(value) for key, value in item.items()}
    return str(item) if isinstance(item, ClauseElement) else item


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the full constraints and indexes of every table."""
    inspector = inspect(connection)
    return {
        table: {
            "columns": [
                (c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(table)
            ],
            "items": {
                item["name"]: _plain(item)
                for item in (
                    inspector.get_pk_constraint(table),
                    *inspector.get_foreign_keys(table),
                    *inspector.get_unique_constraints(table),
                    *inspector.get_check_constraints(table),
                    *inspector.get_indexes(table),
                )
            },
        }
        for table in inspector.get_table_names()
    }


async def _read(engine: AsyncEngine) -> tuple[dict[str, Any], list[Any]]:
    """Return the shapes of the database and the history rows, oldest first."""
    async with engine.connect() as conn:
        shapes = await conn.run_sync(_shapes)
        history = AnnotationHistoryEvent.__table__
        rows = (await conn.execute(select(history).order_by(history.c.event_no))).all()
    return shapes, [tuple(row) for row in rows]


async def _append(engine: AsyncEngine, chain: WorkChain, event_no: int, **values: Any) -> None:
    row = history_row(chain.scope, chain.run_id, chain.assignment_id, event_no=event_no, **values)
    async with engine.begin() as conn:
        await conn.execute(insert(AnnotationHistoryEvent), [row])


async def _assert_append_only(engine: AsyncEngine) -> None:
    for statement in (
        update(AnnotationHistoryEvent).values(reason="changed"),
        delete(AnnotationHistoryEvent),
    ):
        with pytest.raises(IntegrityError, match="annotation_history_event is append-only"):
            async with engine.begin() as conn:
                await conn.execute(statement)


def _head() -> str | None:
    """Return the newest revision, where a refused step down leaves the database."""
    return ScriptDirectory.from_config(alembic_config()).get_current_head()


async def _version(engine: AsyncEngine) -> str:
    async with engine.connect() as conn:
        return (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()


async def test_upgrading_with_events_changes_only_three_things(
    history_engine: AsyncEngine,
) -> None:
    """有事件時升版只改這三件事."""
    await run_alembic(history_engine, "downgrade", EXCLUSION_REVISION)
    chain = await write_chain(history_engine, "history-up@example.test", dataset=True)
    await _append(
        history_engine,
        chain,
        2,
        action="submitted",
        result_snapshot={"outputs": []},
        annotation_record_id=chain.record_id,
        **MEASURED,
    )
    before, rows_before = await _read(history_engine)

    await run_alembic(history_engine, "upgrade", HISTORY_REVISION)
    after, rows_after = await _read(history_engine)

    assert len(rows_before) == 2
    assert rows_after == rows_before
    old, new = before.pop(TABLE), after.pop(TABLE)
    assert after == before
    assert new["columns"] == old["columns"]
    assert old["items"].keys() - new["items"].keys() == {PAIR_CHECK}
    assert new["items"].keys() - old["items"].keys() == {SESSION_INDEX}
    assert {k: v for k, v in new["items"].items() if k != SESSION_INDEX} == {
        k: v for k, v in old["items"].items() if k != PAIR_CHECK
    }
    await _assert_append_only(history_engine)


async def test_the_four_combinations_of_start_and_lead_time_are_stored(
    history_engine: AsyncEngine,
) -> None:
    """起算時間與耗時的四種組合都存得下."""
    chain = await write_chain(history_engine, "history-combinations@example.test", dataset=True)

    await _append(history_engine, chain, 2, **MEASURED)
    await _append(history_engine, chain, 3, started_at=WHEN)
    await _append(history_engine, chain, 4)
    await _append(history_engine, chain, 5, lead_time_ms=25_000)
    with pytest.raises(IntegrityError, match="lead_time_nonnegative"):
        await _append(history_engine, chain, 6, started_at=WHEN, lead_time_ms=-1)

    async with history_engine.connect() as conn:
        stored = (
            await conn.execute(
                select(AnnotationHistoryEvent.started_at, AnnotationHistoryEvent.lead_time_ms)
                .where(AnnotationHistoryEvent.event_no > 1)
                .order_by(AnnotationHistoryEvent.event_no)
            )
        ).all()
    assert [tuple(row) for row in stored] == [
        (WHEN, 60_000),
        (WHEN, None),
        (None, None),
        (None, 25_000),
    ]


async def test_paired_events_step_down_and_up_again(history_engine: AsyncEngine) -> None:
    """成對的事件可以降版再升版."""
    chain = await write_chain(history_engine, "history-round-trip@example.test", dataset=True)
    await _append(history_engine, chain, 2, **MEASURED)
    head, rows = await _read(history_engine)

    await run_alembic(history_engine, "downgrade", EXCLUSION_REVISION)
    lower, rows_below = await _read(history_engine)
    with pytest.raises(IntegrityError, match="lead_time_pair"):
        await _append(history_engine, chain, 3, started_at=WHEN)
    async with history_engine.begin() as conn:
        # Nothing protects the rows of the older revision; the value stays the same.
        await conn.execute(update(AnnotationHistoryEvent).values(reason=""))
    await run_alembic(history_engine, "upgrade", HISTORY_REVISION)
    again, rows_again = await _read(history_engine)

    assert PAIR_CHECK in lower[TABLE]["items"]
    assert SESSION_INDEX not in lower[TABLE]["items"]
    assert again[TABLE] == head[TABLE]
    assert rows_below == rows
    assert rows_again == rows
    await _assert_append_only(history_engine)


@pytest.mark.parametrize(
    "values", [{"started_at": WHEN}, {"lead_time_ms": 25_000}], ids=["unknown", "no-start"]
)
async def test_an_unpaired_event_refuses_the_step_down(
    history_engine: AsyncEngine, values: dict[str, Any]
) -> None:
    """有未知耗時的事件時降版被拒絕."""
    chain = await write_chain(
        history_engine, f"history-refused-{uuid.uuid4().hex[:8]}@example.test", dataset=True
    )
    await _append(history_engine, chain, 2, **values)
    before = await _read(history_engine)

    with pytest.raises(RuntimeError, match="1 event.* only one of started_at and lead_time_ms"):
        await run_alembic(history_engine, "downgrade", EXCLUSION_REVISION)

    assert await _read(history_engine) == before
    assert await _version(history_engine) == _head()
    await _assert_append_only(history_engine)


async def test_a_refusal_further_down_leaves_the_protection_in_place(
    history_engine: AsyncEngine,
) -> None:
    """A dataset stops the step below this one; the whole run must be undone, triggers too."""
    await write_chain(history_engine, "history-refused-below@example.test", dataset=True)
    before = await _read(history_engine)

    with pytest.raises(RuntimeError, match=r"dataset\(s\)"):
        await run_alembic(history_engine, "downgrade", "e2c94b7d10a6")

    assert await _read(history_engine) == before
    assert await _version(history_engine) == _head()
    await _assert_append_only(history_engine)
