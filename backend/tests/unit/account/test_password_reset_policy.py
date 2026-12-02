"""Unit tests for ``PasswordResetPolicy`` and its value objects (reset-password task 2.3).

Spec ``password-reset`` "同一個 Email 每小時最多受理五次" and "重設連結三十分鐘內有效且只能
用一次" at the policy layer (design D2): a reset link expires 30 minutes after ``now``,
the counting window starts one hour before ``now``, and a request counts while
``created_at > window_start``, so the first request stops counting exactly one hour
later ("一小時後恢復受理": ``created_at == window_start`` is out, one microsecond later
is in). The repository applies the same comparison in SQL
(``tests/integration/account/test_password_repository.py``).
"""

import dataclasses
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.account.schemas import PasswordResetAcceptedData
from app.modules.account.service import (
    PasswordResetPolicy,
    PendingResetMail,
    ResetRequestOutcome,
)

NOW = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
LINK_VALUE = "raw-value"
CANARY = "CANARY-value"


def _counted(created_at: datetime, now: datetime) -> bool:
    """The repository's predicate, applied to the policy's window start."""
    return created_at > PasswordResetPolicy().window_start(now)


def test_the_specified_values() -> None:
    policy = PasswordResetPolicy()

    assert policy.link_ttl == timedelta(minutes=30)
    assert policy.max_per_window == 5
    assert policy.window == timedelta(hours=1)


def test_a_link_expires_thirty_minutes_after_now() -> None:
    assert PasswordResetPolicy().expires_at(NOW) == NOW + timedelta(minutes=30)


def test_the_window_starts_one_hour_before_now() -> None:
    assert PasswordResetPolicy().window_start(NOW) == NOW - timedelta(hours=1)


def test_a_request_exactly_one_hour_old_no_longer_counts() -> None:
    first = NOW

    assert _counted(first, first + timedelta(hours=1)) is False
    assert _counted(first + timedelta(microseconds=1), first + timedelta(hours=1)) is True
    assert _counted(first, first + timedelta(minutes=59, seconds=59)) is True


def test_the_policy_is_immutable() -> None:
    with pytest.raises(dataclasses.FrozenInstanceError):
        PasswordResetPolicy().max_per_window = 6  # type: ignore[misc]


@pytest.mark.parametrize(
    "overrides",
    [
        {"max_per_window": 0},
        {"link_ttl": timedelta(0)},
        {"window": timedelta(0)},
    ],
    ids=["no_requests", "no_lifetime", "no_window"],
)
def test_values_the_rules_cannot_honour_are_refused(overrides: dict[str, object]) -> None:
    with pytest.raises(ValueError, match=next(iter(overrides))):
        PasswordResetPolicy(**overrides)  # type: ignore[arg-type]


def test_the_outcome_carries_the_empty_data_and_the_pending_mail() -> None:
    pending = PendingResetMail(to="owner@example.com", raw_token=LINK_VALUE)
    outcome = ResetRequestOutcome(data=PasswordResetAcceptedData(), pending=pending)

    assert outcome.data.model_dump(by_alias=True) == {}
    assert outcome.pending is pending


def test_the_pending_mail_never_shows_the_link_value_in_its_repr() -> None:
    pending = PendingResetMail(to="owner@example.com", raw_token=CANARY)

    assert CANARY not in repr(pending)
    assert "owner@example.com" not in repr(pending)
