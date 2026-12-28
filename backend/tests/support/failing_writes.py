"""Let one write or the commit of a transaction fail, where the driver would raise it.

A test first counts the writes of a transaction that succeeds with ``writes_of``, then repeats it
once per write with that write failing and once under ``failing_commit``. A write added later is
covered without touching the test. ``RefusingRecorder`` stands in for an audit log that rejects
the record before anything is sent; under ``no_audit_records`` the database itself refuses it.
"""

import re
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from typing import Any

from sqlalchemy import Engine, event, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import AuditEntry, AuditEntryError, AuditEvent, AuditRecorder

__all__ = ["RefusingRecorder", "failing_commit", "no_audit_records", "writes_of"]

_WRITE = re.compile(r"\s*(INSERT|UPDATE|DELETE)\b", re.IGNORECASE)
_TABLE = re.compile(r"\s*(?:INSERT INTO|UPDATE|DELETE FROM)\s+\"?(\w+)", re.IGNORECASE)


@contextmanager
def writes_of(engine: Engine, *, fail_at: int | None = None) -> Iterator[list[str]]:
    """Collect the table of every write the app sends; raise instead of the ``fail_at``-th."""
    seen: list[str] = []

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if _WRITE.match(statement) is None:
            return
        found = _TABLE.match(statement)
        assert found is not None
        seen.append(found.group(1))
        if len(seen) == fail_at:
            raise RuntimeError("CANARY-lost the connection")

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", before)


@contextmanager
def failing_commit(engine: Engine) -> Iterator[None]:
    """Let every commit fail as a lost connection would."""

    def commit(_conn: Any) -> None:
        raise RuntimeError("CANARY-lost the connection")

    event.listen(engine, "commit", commit)
    try:
        yield
    finally:
        event.remove(engine, "commit", commit)


class RefusingRecorder(AuditRecorder):
    """Refuses every record, as an entry that does not match its registration would be."""

    def record(self, session: Any, entry: AuditEntry) -> AuditEvent | None:
        """Raise instead of adding the record."""
        raise AuditEntryError("unregistered_action", entry.action)


@asynccontextmanager
async def no_audit_records(engine: AsyncEngine) -> AsyncIterator[None]:
    """Let the database itself refuse every new audit record."""
    if engine.dialect.name == "sqlite":
        create = [
            "CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events"
            " BEGIN SELECT RAISE(ABORT, 'refused'); END"
        ]
        drop = ["DROP TRIGGER refuse_audit"]
    else:
        create = [
            "CREATE FUNCTION refuse_audit() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$",
            "CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events"
            " FOR EACH ROW EXECUTE FUNCTION refuse_audit()",
        ]
        drop = ["DROP TRIGGER refuse_audit ON audit_events", "DROP FUNCTION refuse_audit()"]
    async with engine.begin() as conn:
        for statement in create:
            await conn.execute(text(statement))
    try:
        yield
    finally:
        async with engine.begin() as conn:
            for statement in drop:
                await conn.execute(text(statement))
