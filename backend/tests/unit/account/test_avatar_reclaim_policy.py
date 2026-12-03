"""Policy tests for the daily avatar reclaim worker."""

from datetime import UTC, datetime, timedelta

import pytest

from app.modules.account.service.avatar_reclaim import AvatarReclaimOutcome, AvatarReclaimPolicy


def test_default_policy_keeps_objects_for_twenty_four_hours_and_bounds_work() -> None:
    policy = AvatarReclaimPolicy()
    detached_at = datetime(2026, 12, 2, 8, 30, tzinfo=UTC)

    assert policy.eligible_at(detached_at) == detached_at + timedelta(hours=24)
    assert policy.batch_size == 500
    assert policy.time_budget == timedelta(seconds=240)


@pytest.mark.parametrize(
    "override",
    [
        {"retention": timedelta(0)},
        {"batch_size": 0},
        {"time_budget": timedelta(0)},
    ],
)
def test_policy_rejects_nonpositive_limits(override: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        AvatarReclaimPolicy(**override)  # type: ignore[arg-type]


def test_outcome_contains_only_fixed_counts_and_completion() -> None:
    outcome = AvatarReclaimOutcome(
        processed=4,
        deleted=1,
        missing=1,
        still_referenced=1,
        failed=1,
        batches=2,
        complete=False,
    )

    assert outcome.processed == sum(
        [outcome.deleted, outcome.missing, outcome.still_referenced, outcome.failed]
    )
    assert outcome.batches == 2
    assert outcome.complete is False
