"""How long an annotator worked on an answer, as far as it can be believed (spec 04-02 §耗時).

The browser measures it by its own clock. What cannot be right is stored as unknown and never
refused, because an answer must not be lost to a wrong clock; nothing is put in its place.
"""

from datetime import datetime, timedelta

from app.modules.task.history_types import MAX_LEAD_TIME_MS, WorkTiming

__all__ = ["work_timing"]

_LEEWAY = timedelta(seconds=60)
"""How far the browser's idea of the platform's clock may be off."""


def work_timing(started_at: datetime, lead_time_ms: int | None, now: datetime) -> WorkTiming:
    """Return the time to store for one write of an answer.

    Args:
        started_at: When the item was opened, by the platform's clock as the browser reckons it.
        lead_time_ms: How long the page was visible since then; ``None`` when not measured.
        now: The time of the write.

    Returns:
        The time as measured when it is not negative, fits the column and is no longer than what
        has passed since ``started_at`` and a minute more; otherwise unknown. Work that would
        begin after ``now`` begins at ``now``, and a minute ahead or more makes it unknown.
    """
    began = min(started_at, now)
    if lead_time_ms is None or not 0 <= lead_time_ms <= MAX_LEAD_TIME_MS:
        return WorkTiming.unknown(began)
    passed = now - started_at
    if passed <= -_LEEWAY or timedelta(milliseconds=lead_time_ms) > passed + _LEEWAY:
        return WorkTiming.unknown(began)
    return WorkTiming.measured(began, lead_time_ms)
