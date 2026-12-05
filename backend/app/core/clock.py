"""The single entry point for the current UTC time (backend-agent-rules B13).

Application code reads "now" through ``utc_now`` and never calls
``datetime.now`` or ``time.time`` itself. Classes whose behaviour depends on
the time take a ``Clock`` in their constructor and default it to ``utc_now``,
so tests can pass a fixed clock. Monotonic timers such as
``time.perf_counter`` measure elapsed time and are exempt; a class that budgets
elapsed time takes a ``MonotonicClock`` (default ``time.monotonic``) next to its
``Clock``, so a wall-clock jump neither ends nor extends the budget.

``months_before`` is the one calendar-month step back that every retention period uses,
so two "13 months" rules cannot drift apart.

This module imports only the standard library so every layer may depend on it.
"""

import calendar
from collections.abc import Callable
from datetime import UTC, datetime

__all__ = ["Clock", "MonotonicClock", "months_before", "utc_now"]

Clock = Callable[[], datetime]
"""A zero-argument callable returning a timezone-aware UTC datetime."""

MonotonicClock = Callable[[], float]
"""A zero-argument callable returning monotonic seconds, such as ``time.monotonic``.

Only differences between two readings mean anything; use it for elapsed time, never as
"now"."""


def utc_now() -> datetime:
    """Return the current time as a timezone-aware UTC datetime.

    Takes no arguments so it can be used directly as a SQLAlchemy
    ``default=`` or ``onupdate=``. Has no side effects.
    """
    return datetime.now(UTC)


def months_before(moment: datetime, months: int) -> datetime:
    """Return ``moment`` moved back ``months`` calendar months, time of day and zone kept.

    When the target month has no such day (31 March back to February), the last day of
    the target month is used. Pure and free of side effects.

    Args:
        moment: The moment to step back from; the caller passes an aware ``datetime``.
        months: How many calendar months to step back; the caller passes ``>= 0``.

    Returns:
        The moment ``months`` calendar months earlier.
    """
    index = moment.year * 12 + (moment.month - 1) - months
    year, month = divmod(index, 12)
    month += 1
    day = min(moment.day, calendar.monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)
