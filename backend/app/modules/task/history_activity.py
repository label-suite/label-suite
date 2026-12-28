"""What follows from the history events a viewer may see: the last action and the time spent.

Pure functions. The caller passes only the events of one slot that the viewer may see, so
neither the last action nor the total ever tells of one he may not.
"""

import uuid
from collections.abc import Iterable
from datetime import datetime

from app.modules.task.history_types import EventHeader, ShownTiming, TotalTime

__all__ = ["latest", "shown_timing", "total_time"]


def latest(events: Iterable[EventHeader]) -> EventHeader | None:
    """Return the newest event of one slot; at the same time, the one written last."""
    return max(events, key=lambda event: (event.occurred_at, event.event_no), default=None)


def shown_timing(started_at: datetime | None, lead_time_ms: int | None) -> ShownTiming:
    """Return what the two stored columns mean; the beginning itself is not passed on.

    A number is always shown, also on an old event without a beginning. A beginning alone is a
    time that could not be measured, and an event without both has no time of its own.
    """
    if lead_time_ms is not None:
        return ShownTiming(state="measured", lead_time_ms=lead_time_ms)
    return ShownTiming(state="not_recorded" if started_at is None else "unknown", lead_time_ms=None)


def total_time(events: Iterable[EventHeader]) -> TotalTime:
    """Return the time spent on one slot.

    One account that starts once counts once, with the longest of its times, whichever roles
    it acted in. Different accounts and beginnings add up, and so does every time without a
    beginning. One time that is unknown makes the whole unknown: a smaller number would look
    like the truth. No time at all is not 0 either.
    """
    by_start: dict[tuple[uuid.UUID, datetime], int] = {}
    without_start = 0
    measured = False
    for event in events:
        timing = shown_timing(event.started_at, event.lead_time_ms)
        if timing.state == "unknown":
            return TotalTime(state="unknown", lead_time_ms=None)
        if timing.lead_time_ms is None:
            continue
        measured = True
        if event.started_at is None:
            without_start += timing.lead_time_ms
        else:
            key = (event.actor_user_id, event.started_at)
            by_start[key] = max(by_start.get(key, 0), timing.lead_time_ms)
    if not measured:
        return TotalTime(state="not_recorded", lead_time_ms=None)
    return TotalTime(state="measured", lead_time_ms=without_start + sum(by_start.values()))
