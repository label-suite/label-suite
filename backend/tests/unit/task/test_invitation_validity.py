"""How long a task invitation is valid (spec "邀請從寄出起 7 天有效"; design D2)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.modules.task.invitation_validity import INVITATION_VALID_DAYS, sent_after

NOW = datetime(2026, 12, 24, 8, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("age", "valid"),
    [
        (timedelta(0), True),
        (timedelta(days=7, minutes=-1), True),
        (timedelta(days=7, microseconds=-1), True),
        (timedelta(days=7), False),
        (timedelta(days=8), False),
    ],
    ids=["just sent", "a minute left", "the last moment", "exactly 7 days", "8 days"],
)
def test_an_invitation_is_valid_until_seven_days_have_passed(age: timedelta, valid: bool) -> None:
    assert ((NOW - age) > sent_after(NOW)) is valid


def test_the_rule_is_seven_days() -> None:
    assert INVITATION_VALID_DAYS == 7
