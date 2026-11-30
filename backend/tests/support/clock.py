"""A settable fake UTC clock for driving Celery beat (daily-scheduler design D5).

``PersistentScheduler`` pickles every schedule entry into its shelve file on each sync,
and ``crontab.__reduce__`` pickles its ``nowfun`` too. A clock object with its own state
would be copied by that pickle, so the copy read back from the file would stop following
the test. The fake clock is therefore a module-level function reading module-level state,
which pickles by reference: ``fake_utc_now`` is the ``Clock`` and ``set_fake_now`` moves it.
"""

from datetime import UTC, datetime

__all__ = ["fake_utc_now", "set_fake_now"]

_now = datetime(2026, 1, 1, tzinfo=UTC)


def set_fake_now(value: datetime) -> None:
    """Make ``fake_utc_now`` return ``value`` from now on; ``value`` must be aware UTC."""
    offset = value.utcoffset()
    if offset is None or offset.total_seconds() != 0:
        raise ValueError("the fake clock only holds timezone-aware UTC times")
    global _now
    _now = value


def fake_utc_now() -> datetime:
    """Return the time last given to ``set_fake_now``; a ``Clock`` for tests."""
    return _now
