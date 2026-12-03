"""The orphan sweep policy bounds one run and refuses limits past the listing interface."""

import pytest

from app.modules.account.service.avatar_orphan_sweep import AvatarOrphanSweepPolicy


def test_defaults_bound_one_run() -> None:
    policy = AvatarOrphanSweepPolicy()

    assert (policy.page_size, policy.max_objects) == (500, 20000)
    assert (policy.page_entry_budget, policy.max_entries) == (200000, 2000000)


@pytest.mark.parametrize("field", ["page_size", "max_objects", "page_entry_budget", "max_entries"])
@pytest.mark.parametrize("value", [0, -1, True, 1.5])
def test_non_positive_integer_limits_are_refused(field: str, value: object) -> None:
    with pytest.raises(ValueError, match=field):
        AvatarOrphanSweepPolicy(**{field: value})  # type: ignore[arg-type]


def test_page_limits_stay_within_the_listing_interface() -> None:
    assert AvatarOrphanSweepPolicy(page_size=1000, page_entry_budget=200000).page_size == 1000
    with pytest.raises(ValueError, match="page_size"):
        AvatarOrphanSweepPolicy(page_size=1001)
    with pytest.raises(ValueError, match="page_entry_budget"):
        AvatarOrphanSweepPolicy(page_entry_budget=200001)
