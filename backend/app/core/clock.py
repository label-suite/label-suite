"""The single entry point for the current UTC time (backend-agent-rules B13).

Application code reads "now" through ``utc_now`` and never calls
``datetime.now`` or ``time.time`` itself. Classes whose behaviour depends on
the time take a ``Clock`` in their constructor and default it to ``utc_now``,
so tests can pass a fixed clock. Monotonic timers such as
``time.perf_counter`` measure elapsed time and are exempt.

This module imports only the standard library so every layer may depend on it.
"""

from collections.abc import Callable
from datetime import UTC, datetime

__all__ = ["Clock", "utc_now"]

Clock = Callable[[], datetime]
"""A zero-argument callable returning a timezone-aware UTC datetime."""


def utc_now() -> datetime:
    """Return the current time as a timezone-aware UTC datetime.

    Takes no arguments so it can be used directly as a SQLAlchemy
    ``default=`` or ``onupdate=``. Has no side effects.
    """
    return datetime.now(UTC)
