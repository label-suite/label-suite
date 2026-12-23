"""Fail or stop a request at one of its writes, at the boundary to the database driver.

``WriteFaults`` numbers every statement of a request that writes a task, a dataset or the audit
log, and its commit, and makes one of them fail. ``PausedWrite`` stops a request inside its
transaction at the first statement that matches, until the test lets it go on. Both listen to
the engine, so none of the application's own code is replaced (testing-agent-rules T4) and a
changed order of the writes is noticed.
"""

import asyncio
import re
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from typing import Any

from sqlalchemy import Engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.util import await_only

from tests.factories.datasets import CANARIES

__all__ = ["PausedWrite", "WriteFaults", "paused_write", "write_faults"]

_WRITES = re.compile(r"\s*(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:task|dataset|audit_events)")


def _database_error() -> OperationalError:
    """Return an error whose text holds an answer, as a refused row's detail would.

    The name of the constant and not its value is in the source, which a traceback shows.
    """
    leaked = CANARIES["answer"]
    return OperationalError(leaked, {}, Exception(leaked))


class WriteFaults:
    """Counts the write points of a request and fails the ``fail_at``-th one."""

    def __init__(self) -> None:
        self.points: list[str] = []
        self.fail_at: int | None = None
        self._writing = False

    def arm(self, fail_at: int | None) -> None:
        """Start counting again; ``None`` lets everything pass."""
        self.points, self.fail_at, self._writing = [], fail_at, False

    def statement(self, *args: Any) -> None:
        """Count a statement that writes."""
        if _WRITES.match(str(args[2])):
            self._writing = True
            self._pass_through(" ".join(str(args[2]).split()[:3]))

    def commit(self, _connection: Any) -> None:
        """Count the commit of a transaction that wrote."""
        if self._writing:
            self._pass_through("COMMIT")

    def _pass_through(self, name: str) -> None:
        self.points.append(name)
        if len(self.points) == self.fail_at:
            raise _database_error()


@contextmanager
def write_faults(engine: Engine) -> Iterator[WriteFaults]:
    """Count the writes sent through ``engine`` inside the block."""
    faults = WriteFaults()
    event.listen(engine, "before_cursor_execute", faults.statement)
    event.listen(engine, "commit", faults.commit)
    try:
        yield faults
    finally:
        event.remove(engine, "before_cursor_execute", faults.statement)
        event.remove(engine, "commit", faults.commit)


class PausedWrite:
    """Stops the first statement that starts with ``start``.

    Attributes:
        reached: Set once a request stands there, with its transaction open.
        go_on: Set it to let the request go on.
    """

    def __init__(self, start: str) -> None:
        self._start = start
        self.reached = asyncio.Event()
        self.go_on = asyncio.Event()
        self._gone = asyncio.Event()

    def statement(self, *args: Any) -> None:
        """Wait in the greenlet the async engine runs the statement in."""
        if not self.reached.is_set() and str(args[2]).lstrip().startswith(self._start):
            self.reached.set()
            await_only(self.go_on.wait())
            self._gone.set()

    async def leave(self) -> None:
        """Let the request go on and wait until it is past the statement."""
        self.go_on.set()
        if self.reached.is_set():
            await self._gone.wait()


@asynccontextmanager
async def paused_write(engine: Engine, start: str) -> AsyncIterator[PausedWrite]:
    """Pause one request at a write inside the block; it goes on at the end at the latest."""
    paused = PausedWrite(start)
    event.listen(engine, "before_cursor_execute", paused.statement)
    try:
        yield paused
    finally:
        # The engine goes through its listeners while the request stands in one of them.
        await paused.leave()
        event.remove(engine, "before_cursor_execute", paused.statement)
