"""Unit tests for ``EmailChangePolicy`` (email-change system-design D2, D11).

A link lasts 30 minutes from the mail that carried it; a resend waits 60 seconds from the
last mail. ``resend_wait_seconds`` is what ``resendAvailableInSeconds`` reports: whole
seconds rounded up, 0 from exactly 60 seconds on, never negative and never above 60.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.modules.account.service.email_change import EmailChangePolicy

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


def test_the_policy_is_thirty_minutes_and_sixty_seconds() -> None:
    policy = EmailChangePolicy()

    assert policy.link_ttl == timedelta(minutes=30)
    assert policy.resend_cooldown == timedelta(seconds=60)


def test_a_link_expires_thirty_minutes_after_its_mail() -> None:
    assert EmailChangePolicy().expires_at(T0) == T0 + timedelta(minutes=30)


@pytest.mark.parametrize(
    ("elapsed", "wait"),
    [
        (timedelta(0), 60),
        (timedelta(milliseconds=1), 60),
        (timedelta(seconds=0.5), 60),
        (timedelta(seconds=1), 59),
        (timedelta(seconds=20), 40),
        (timedelta(seconds=59), 1),
        (timedelta(seconds=59, microseconds=999_999), 1),
        (timedelta(seconds=60), 0),
        (timedelta(seconds=61), 0),
        (timedelta(hours=2), 0),
    ],
)
def test_the_resend_wait_rounds_up_and_reaches_zero_at_sixty_seconds(
    elapsed: timedelta, wait: int
) -> None:
    assert EmailChangePolicy().resend_wait_seconds(T0, T0 + elapsed) == wait


def test_a_last_send_in_the_future_never_waits_more_than_the_cooldown() -> None:
    assert EmailChangePolicy().resend_wait_seconds(T0 + timedelta(seconds=30), T0) == 60
