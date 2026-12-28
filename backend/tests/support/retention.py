"""Stand-ins for the daily purge's injection points (design D9, D10).

``SteppingClock`` is a ``Clock`` that moves forward a fixed step on every call, so a
test can make the purge's time budget run out after a chosen number of batches.
``SteppingTimer`` does the same for a ``MonotonicClock``, counting seconds as a float.
``ReferencedSessions`` and ``FailingReferences`` implement ``SessionReferenceChecker``:
the first reports chosen sessions as still referenced by annotation work, the second
raises a given error on a chosen call. Both are handed to
``AccountRetentionService.purge_login_sessions``; ``NothingReferenced`` is registered by name
for the task. Nothing is patched.
"""

import uuid
from collections.abc import Iterable, Sequence
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

__all__ = [
    "FailingReferences",
    "NothingReferenced",
    "ReferencedSessions",
    "SteppingClock",
    "SteppingTimer",
]


class SteppingClock:
    """Returns ``start``, then ``start + step``, ``start + 2 * step`` and so on.

    Args:
        start: The first time returned; timezone-aware UTC.
        step: How far each later call moves.
    """

    def __init__(self, start: datetime, step: timedelta) -> None:
        self._next = start
        self._step = step
        self.calls = 0

    def __call__(self) -> datetime:
        """Return the current time and move on by one step."""
        now = self._next
        self._next += self._step
        self.calls += 1
        return now


class SteppingTimer:
    """Returns ``0.0``, then ``step``, ``2 * step`` and so on, in seconds.

    Args:
        step: How many seconds each later call moves.
    """

    def __init__(self, step: float) -> None:
        self._next = 0.0
        self._step = step
        self.calls = 0

    def __call__(self) -> float:
        """Return the current reading and move on by one step."""
        now = self._next
        self._next += self._step
        self.calls += 1
        return now


class ReferencedSessions:
    """Reports the given sessions as referenced and records every batch it was asked about.

    Args:
        ids: The sessions annotation work still refers to.
    """

    def __init__(self, ids: Iterable[uuid.UUID]) -> None:
        self._ids = set(ids)
        self.asked: list[list[uuid.UUID]] = []

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return the given sessions that are in this batch."""
        self.asked.append(list(session_ids))
        return self._ids & set(session_ids)


class FailingReferences:
    """Reports nothing referenced, but raises ``error`` on call number ``fail_on``.

    Args:
        error: The exception to raise, as is.
        fail_on: Which call (1-based) raises.
    """

    def __init__(self, error: Exception, fail_on: int) -> None:
        self._error = error
        self._fail_on = fail_on
        self.calls = 0

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return an empty set, or raise on the chosen call."""
        self.calls += 1
        if self.calls == self._fail_on:
            raise self._error
        return set()


class NothingReferenced(ReferencedSessions):
    """A source to register by name: it is made without arguments and refers to nothing."""

    def __init__(self) -> None:
        super().__init__([])
