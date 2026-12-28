"""Unit tests of the last action and the time spent on a slot (annotation-history D5).

Covers the spec ``annotation-history`` requirements "累計耗時只給單位自己的審核員" and "耗時的狀態
分得開" as far as they are arithmetic; who gets a total is tested with the reader.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.task.history_activity import latest, shown_timing, total_time
from app.modules.task.history_types import EventHeader, ShownTiming, TotalTime

START = datetime(2026, 12, 23, 2, 0, tzinfo=UTC)
LATER = START + timedelta(hours=1)
WANG, LEE = uuid.uuid4(), uuid.uuid4()


def _event(event_no: int = 1, **values: Any) -> EventHeader:
    return EventHeader(
        **{
            "id": uuid.uuid4(),
            "assignment_id": uuid.uuid4(),
            "event_no": event_no,
            "action": "submitted",
            "actor_membership_id": uuid.uuid4(),
            "actor_user_id": WANG,
            "actor_task_role": "annotator",
            "started_at": None,
            "lead_time_ms": None,
            "occurred_at": LATER,
        }
        | values
    )


def _time(started_at: datetime | None, seconds: int | None, **values: Any) -> EventHeader:
    milliseconds = None if seconds is None else seconds * 1000
    return _event(started_at=started_at, lead_time_ms=milliseconds, **values)


def test_the_newest_event_is_the_last_action() -> None:
    older, newer = _event(2, occurred_at=START), _event(1, occurred_at=LATER)

    assert latest([newer, older]) is newer
    assert latest([older, newer]) is newer


def test_at_the_same_time_the_event_written_last_wins() -> None:
    first, second = _event(1), _event(2)

    assert latest([second, first]) is second


def test_a_slot_without_events_has_no_last_action() -> None:
    assert latest([]) is None


def test_one_opening_counts_its_longest_time_and_the_others_add_up() -> None:
    """累計耗時同一次開啟取最大."""
    events = [_time(START, 30), _time(START, 80), _time(LATER, 40), _time(None, 25)]

    assert total_time(events) == TotalTime(state="measured", lead_time_ms=145_000)


def test_the_same_account_in_two_roles_is_one_person() -> None:
    """同一個人用兩個角色時仍算同一人."""
    events = [
        _time(START, 30, actor_task_role="reviewer"),
        _time(START, 80, actor_task_role="project_leader"),
    ]

    assert total_time(events) == TotalTime(state="measured", lead_time_ms=80_000)


def test_two_people_who_started_together_add_up() -> None:
    events = [_time(START, 30), _time(START, 80, actor_user_id=LEE)]

    assert total_time(events) == TotalTime(state="measured", lead_time_ms=110_000)


def test_a_slot_submitted_twice_from_one_opening_counts_the_longer_time() -> None:
    """改過再送是第二筆已送出: the second submission of the same opening took longer."""
    events = [_time(START, 30, event_no=1), _time(START, 90, event_no=2)]

    assert total_time(events) == TotalTime(state="measured", lead_time_ms=90_000)


def test_every_time_without_a_beginning_adds_up() -> None:
    assert total_time([_time(None, 25), _time(None, 25)]).lead_time_ms == 50_000


def test_one_unknown_time_makes_the_total_unknown() -> None:
    """有一筆未知時整個是未知."""
    events = [_time(START, 30), _time(LATER, None), _time(None, 25)]

    assert total_time(events) == TotalTime(state="unknown", lead_time_ms=None)


@pytest.mark.parametrize("events", [[], [_event()]], ids=["no-event", "no-time-of-its-own"])
def test_no_time_at_all_is_not_zero(events: list[EventHeader]) -> None:
    assert total_time(events) == TotalTime(state="not_recorded", lead_time_ms=None)


def test_a_measured_zero_is_a_number() -> None:
    assert total_time([_time(START, 0)]) == TotalTime(state="measured", lead_time_ms=0)


@pytest.mark.parametrize(
    ("started_at", "lead_time_ms", "expected"),
    [
        (START, 60_000, ShownTiming("measured", 60_000)),
        (START, None, ShownTiming("unknown", None)),
        (None, None, ShownTiming("not_recorded", None)),
        (None, 60_000, ShownTiming("measured", 60_000)),
    ],
)
def test_the_four_combinations_read_as_three_states(
    started_at: datetime | None, lead_time_ms: int | None, expected: ShownTiming
) -> None:
    """四種組合讀成三種狀態."""
    assert shown_timing(started_at, lead_time_ms) == expected
