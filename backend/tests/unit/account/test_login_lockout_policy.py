"""Unit tests for ``LoginLockoutPolicy`` (login-state-security 2.4; design D2)."""

from datetime import timedelta

import pytest

from app.modules.account.service.lockout import LoginLockoutPolicy


def test_the_defaults_are_ten_attempts_thirty_minutes_and_thirty_days() -> None:
    policy = LoginLockoutPolicy()

    assert policy.max_attempts == 10
    assert policy.lock_duration == timedelta(minutes=30)
    assert policy.idle_reset == timedelta(days=30)
    assert (policy.lock_seconds, policy.idle_seconds) == (1800, 2_592_000)


@pytest.mark.parametrize(
    "overrides",
    [
        {"max_attempts": 0},
        {"lock_duration": timedelta(0)},
        {"lock_duration": timedelta(milliseconds=500)},
        {"idle_reset": timedelta(seconds=-1)},
        {"idle_reset": timedelta(minutes=30)},
        {"lock_duration": timedelta(days=2), "idle_reset": timedelta(days=1)},
    ],
    ids=[
        "no_attempts",
        "zero_lock",
        "sub_second_lock",
        "negative_idle",
        "idle_equal",
        "idle_short",
    ],
)
def test_unreasonable_values_are_refused(overrides: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        LoginLockoutPolicy(**overrides)  # type: ignore[arg-type]
