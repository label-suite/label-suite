"""Unit tests for ``RegistrationPolicy`` (self-register task 3.2, design D2).

The decided values (30-minute links, superseding on, 5 per hour, 30 minutes kept after
expiry), the boundaries of expiry, the counting window and the purge cut-off, and the
two construction checks: superseding must stay on (the partial unique index is always
there) and the kept rows must cover the counting window.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.modules.account.service import RegistrationPolicy

NOW = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)


def test_the_defaults_are_the_decided_values() -> None:
    policy = RegistrationPolicy()

    assert policy.link_ttl == timedelta(minutes=30)
    assert policy.supersede_previous is True
    assert policy.max_per_window == 5
    assert policy.window == timedelta(hours=1)
    assert policy.retention_after_expiry == timedelta(minutes=30)


def test_a_link_expires_link_ttl_after_now() -> None:
    assert RegistrationPolicy().expires_at(NOW) == NOW + timedelta(minutes=30)


def test_the_window_starts_one_window_before_now() -> None:
    assert RegistrationPolicy().window_start(NOW) == NOW - timedelta(hours=1)


def test_rows_are_purged_once_expired_for_the_retention_period() -> None:
    assert RegistrationPolicy().purge_before(NOW) == NOW - timedelta(minutes=30)


def test_a_row_is_kept_for_as_long_as_it_counts() -> None:
    policy = RegistrationPolicy()
    created = NOW
    # A row stops counting when created_at is no longer after window_start, and is purged
    # when expires_at is before purge_before; at no moment is a counted row purgeable.
    for minutes in range(0, 121):
        at = created + timedelta(minutes=minutes)
        counted = created > policy.window_start(at)
        purgeable = policy.expires_at(created) < policy.purge_before(at)
        assert not (counted and purgeable)


def test_superseding_cannot_be_turned_off() -> None:
    with pytest.raises(ValueError, match="supersede_previous"):
        RegistrationPolicy(supersede_previous=False)


def test_retention_shorter_than_the_window_is_refused() -> None:
    with pytest.raises(ValueError, match="retention"):
        RegistrationPolicy(retention_after_expiry=timedelta(minutes=29))


def test_retention_exactly_covering_the_window_is_accepted() -> None:
    policy = RegistrationPolicy(
        link_ttl=timedelta(minutes=10), retention_after_expiry=timedelta(minutes=50)
    )

    assert policy.link_ttl + policy.retention_after_expiry == policy.window


def test_no_limit_is_allowed() -> None:
    assert RegistrationPolicy(max_per_window=None).max_per_window is None


@pytest.mark.parametrize("limit", [0, -1])
def test_a_limit_below_one_is_refused(limit: int) -> None:
    with pytest.raises(ValueError, match="max_per_window"):
        RegistrationPolicy(max_per_window=limit)
