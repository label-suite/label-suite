"""The clock of the database, for a time that several workers compare (iaa-computing design).

Two workers may run on two machines whose clocks differ. What one of them wrote is compared with
the clock both share. Everything else takes the time from ``app.core.clock``
(backend-agent-rules B13).
"""

from datetime import timedelta
from typing import Any

from sqlalchemy import ColumnElement
from sqlalchemy.ext.compiler import compiles

from app.core.db import UtcDateTime

__all__ = ["DatabaseNow"]


class DatabaseNow(ColumnElement[Any]):
    """The time at which the database gets to this expression, to the millisecond at least.

    On PostgreSQL it goes on while a statement waits for a lock, unlike ``now()``.

    Args:
        ago: How much earlier; whole seconds.
    """

    inherit_cache = False
    type = UtcDateTime()

    def __init__(self, ago: timedelta = timedelta()) -> None:
        self.seconds = int(ago.total_seconds())


@compiles(DatabaseNow, "postgresql")
def _on_postgresql(element: DatabaseNow, _compiler: Any, **_: Any) -> str:
    return f"(clock_timestamp() - interval '{element.seconds:d} seconds')"


@compiles(DatabaseNow, "sqlite")
def _on_sqlite(element: DatabaseNow, _compiler: Any, **_: Any) -> str:
    # The text ``UtcDateTime`` stores has six digits after the second.
    return f"(strftime('%Y-%m-%d %H:%M:%f', 'now', '-{element.seconds:d} seconds') || '000')"
