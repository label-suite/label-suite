"""Empty the tables whose rows the database refuses to change or delete.

Test cleanup is the one place that must get past the triggers of the append-only and sealed
tables; no application code can, and ``app/`` offers no function for it.
"""

from collections.abc import AsyncIterator, Iterable
from contextlib import asynccontextmanager

from sqlalchemy import delete, inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.core.db import Base
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
)
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer

__all__ = ["delete_rows", "empty_history", "triggers_lifted"]

APPEND_ONLY = (
    AnnotationHistoryEvent,
    AnnotationReviewRevision,
    AnnotationArbitrationVote,
    AnnotationFinalAnswer,
    AnnotationExceptionResolution,
)
REVIEW_MODELS = (
    AnnotationExceptionResolution,
    AnnotationFinalAnswer,
    AnnotationArbitrationVote,
    AnnotationReviewRevision,
    AnnotationReviewDraft,
    AnnotationReviewUnit,
)
"""The tables of the reviews, children first."""


@asynccontextmanager
async def triggers_lifted(conn: AsyncConnection, *tables: str) -> AsyncIterator[None]:
    """Lift the triggers of ``tables`` for the block, inside the caller's transaction.

    The Seeder triggers refuse to delete the Seeder row, the dataset triggers refuse to
    delete a sealed version, and the audit log and the annotation history refuse to lose a
    row, all by design. The triggers are back before the transaction commits; a failure
    rolls the whole step back, triggers included. PostgreSQL disables and re-enables them;
    SQLite has no switch, so they are dropped and recreated from their stored DDL. A table
    without triggers, as in an older revision, is left as it is.
    """
    if conn.dialect.name == "postgresql":
        for table in tables:
            await conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER USER"))
        yield
        for table in tables:
            await conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER USER"))
        return
    stored = text("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = :t")
    triggers = [row for table in tables for row in (await conn.execute(stored, {"t": table})).all()]
    if triggers:
        await _begin_on_sqlite(conn)
    for name, _ in triggers:
        await conn.execute(text(f'DROP TRIGGER "{name}"'))
    yield
    for _, ddl in triggers:
        await conn.exec_driver_sql(ddl)


async def _begin_on_sqlite(conn: AsyncConnection) -> None:
    """Open the transaction that SQLAlchemy only announced.

    The driver sends ``BEGIN`` before the first ``INSERT``, ``UPDATE`` or ``DELETE`` and not
    before DDL. A ``DROP TRIGGER`` that comes first would take effect at once, and rolling
    back would not bring the trigger back.
    """
    driver = (await conn.get_raw_connection()).driver_connection
    if driver is not None and not driver.in_transaction:
        await conn.exec_driver_sql("BEGIN")


async def delete_rows(conn: AsyncConnection, models: Iterable[type[Base]]) -> None:
    """Delete every row of ``models`` in the order given, the append-only ones included."""
    for model in models:
        if model in APPEND_ONLY:
            async with triggers_lifted(conn, model.__tablename__):
                await conn.execute(delete(model))
        else:
            await conn.execute(delete(model))


async def empty_history(engine: AsyncEngine) -> None:
    """Delete the rulings, the reviews and the history events, so any revision can be stepped down.

    The history revision refuses to step down over an event with an unknown lead time, and the
    review revisions over a unit that was reviewed or ruled on. A run that was killed may have left
    one on a shared PostgreSQL database, so a fixture that starts with ``downgrade base`` calls this
    first. Tables that are not there are left out.
    """
    async with engine.begin() as conn:
        present = await conn.run_sync(lambda sync: set(inspect(sync).get_table_names()))
        models = (*REVIEW_MODELS, AnnotationHistoryEvent)
        await delete_rows(conn, (model for model in models if model.__tablename__ in present))
