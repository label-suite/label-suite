"""Unit tests for the retention policy and ``months_before`` (login-state-security 3.1).

Spec ``account-retention`` "登入狀態的結束時刻": "ended N months ago" means the end is
not later than now minus N calendar months, and a target month without that day takes
its last day. The cutoffs come from the existing session, registration and reset
policies; only the retention period, the token grace, the batch size and the time
budget are new numbers.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.core.clock import months_before
from app.core.cookies import ENDED_SESSION_GRACE
from app.modules.account.service.password_reset import PasswordResetPolicy
from app.modules.account.service.registration import RegistrationPolicy
from app.modules.account.service.retention import RetentionOutcome, RetentionPolicy
from app.modules.account.service.session import SessionPolicy


def _at(year: int, month: int, day: int, hour: int = 0) -> datetime:
    return datetime(year, month, day, hour, tzinfo=UTC)


@pytest.mark.parametrize(
    ("moment", "expected"),
    [
        (_at(2027, 3, 31), _at(2026, 2, 28)),
        (_at(2025, 3, 31), _at(2024, 2, 29)),
        (_at(2027, 1, 31), _at(2025, 12, 31)),
        (_at(2028, 2, 29, 12), _at(2027, 1, 29, 12)),
        (_at(2026, 2, 17, 12), _at(2025, 1, 17, 12)),
    ],
    ids=["march_31", "leap_february", "january_31", "keeps_the_time", "plain_day"],
)
def test_thirteen_months_before_takes_the_month_end_when_the_day_is_missing(
    moment: datetime, expected: datetime
) -> None:
    assert months_before(moment, 13) == expected


def test_months_before_keeps_microseconds_and_the_zone() -> None:
    moment = datetime(2026, 5, 31, 23, 59, 59, 999_999, tzinfo=UTC)

    result = months_before(moment, 1)

    assert result == datetime(2026, 4, 30, 23, 59, 59, 999_999, tzinfo=UTC)
    assert result.tzinfo is UTC


def test_the_defaults() -> None:
    policy = RetentionPolicy()

    assert policy.session_retention_months == 13
    assert policy.token_grace_after_natural_end == ENDED_SESSION_GRACE == timedelta(days=30)
    assert policy.batch_size == 500
    assert policy.time_budget == timedelta(seconds=240)


def test_the_session_cutoffs_use_the_two_session_limits() -> None:
    now = _at(2027, 3, 31)
    sessions = SessionPolicy()

    cutoffs = RetentionPolicy().session_cutoffs(now)

    assert cutoffs.revoked_before == _at(2026, 2, 28)
    assert cutoffs.started_before == _at(2026, 2, 28) - sessions.absolute_limit
    assert cutoffs.seen_before == _at(2026, 2, 28) - sessions.idle_limit


def test_the_spec_example_of_a_natural_end_is_due() -> None:
    cutoffs = RetentionPolicy().session_cutoffs(_at(2026, 2, 17, 12))

    # started 2025-01-01, last seen 2025-01-10: ended 2025-01-17 (seen + 7 days)
    assert not _at(2025, 1, 1) <= cutoffs.started_before
    assert _at(2025, 1, 10) <= cutoffs.seen_before


def test_the_token_cutoffs_add_thirty_days_after_the_natural_end() -> None:
    now = _at(2026, 11, 30, 8)
    sessions = SessionPolicy()

    cutoffs = RetentionPolicy().token_cutoffs(now)

    assert cutoffs.started_before == now - sessions.absolute_limit - timedelta(days=30)
    assert cutoffs.seen_before == now - sessions.idle_limit - timedelta(days=30)


def test_the_request_cutoffs_come_from_their_own_policies() -> None:
    now = _at(2026, 11, 30, 8)
    policy = RetentionPolicy()

    assert policy.registration_before(now) == RegistrationPolicy().purge_before(now)
    assert policy.password_reset_before(now) == PasswordResetPolicy().window_start(now)
    assert policy.registration_before(now) == now - timedelta(minutes=30)
    assert policy.password_reset_before(now) == now - timedelta(hours=1)


@pytest.mark.parametrize(
    "overrides",
    [
        {"session_retention_months": 0},
        {"token_grace_after_natural_end": timedelta(seconds=-1)},
        {"batch_size": 0},
        {"time_budget": timedelta(0)},
    ],
    ids=["no_months", "negative_grace", "empty_batch", "no_budget"],
)
def test_unreasonable_values_are_refused(overrides: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        RetentionPolicy(**overrides)  # type: ignore[arg-type]


def test_an_outcome_holds_only_counts() -> None:
    outcome = RetentionOutcome(removed=2, scrubbed=1, batches=1, complete=True)

    assert (outcome.removed, outcome.scrubbed, outcome.batches, outcome.complete) == (2, 1, 1, True)
