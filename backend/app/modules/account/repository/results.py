"""Shared helper for reading the outcome of a data-changing statement."""

from typing import Any, cast

from sqlalchemy import CursorResult

__all__ = ["rowcount"]


def rowcount(result: object) -> int:
    """Return the affected-row count of an ``UPDATE`` or ``DELETE`` result.

    Args:
        result: What ``Session.execute`` returned for the statement; always a
            ``CursorResult`` for ``UPDATE`` and ``DELETE``.
    """
    return int(cast("CursorResult[Any]", result).rowcount)
