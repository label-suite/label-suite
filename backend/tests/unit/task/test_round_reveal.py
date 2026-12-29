"""Unit tests of when a dry-run round is revealed.

Covers the spec ``annotation-history`` requirement "試標回合在等待 IAA 確認之後才算已揭露".
"""

from datetime import UTC, datetime
from inspect import signature

import pytest

from app.modules.task.round_reveal import is_round_revealed

ENDED = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)


def test_a_round_that_ended_is_revealed_whatever_its_iaa_is() -> None:
    """回合結束後即使 IAA 還沒算完也已揭露: the function cannot even be told about the IAA."""
    assert is_round_revealed("dry_run", ENDED)
    assert list(signature(is_round_revealed).parameters) == ["run_type", "completed_at"]


@pytest.mark.parametrize(
    ("run_type", "completed_at"),
    [("dry_run", None), (None, None), (None, ENDED), ("official_run", None)],
    ids=["running-or-back-to-draft", "nothing-known", "stage-unknown", "official-run"],
)
def test_a_round_without_an_end_is_not_revealed(
    run_type: str | None, completed_at: datetime | None
) -> None:
    """進行中的回合沒有揭露."""
    assert not is_round_revealed(run_type, completed_at)


def test_a_later_round_takes_nothing_back() -> None:
    """揭露後不收回: each round is judged by its own end and nothing else."""
    first, second = ENDED, None

    assert is_round_revealed("dry_run", first)
    assert not is_round_revealed("dry_run", second)
    assert is_round_revealed("dry_run", first)
