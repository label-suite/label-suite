"""How the numbers of a reviewer's task summary are made (spec review-task-summary).

The keys of the output types are made up on purpose: nothing is decided by them (Hard Rule 5).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

import pytest

from app.modules.task.agreement_targets import AgreementTarget
from app.modules.task.review_summary_rules import (
    SummaryAgreement,
    coverage_rate,
    is_completed,
    summary_agreement,
)

THREE = ("alpha", "beta", "gamma")
UNAVAILABLE = SummaryAgreement("unavailable")


def _value(value: float) -> SummaryAgreement:
    return SummaryAgreement("value", value=value)


def _passed(met: int, thresholds: int) -> SummaryAgreement:
    return SummaryAgreement("passed", met_count=met, threshold_count=thresholds)


# --- 審核覆蓋率 ----------------------------------------------------------------------------


def test_without_any_unit_the_coverage_is_zero() -> None:
    """[04-01-S140] 覆蓋率總數為零."""
    assert coverage_rate(units=0, pending=0) == 0


def test_the_coverage_has_one_decimal_place() -> None:
    """[04-01-S207] 審核覆蓋率算到小數一位."""
    assert coverage_rate(units=3, pending=2) == Decimal("33.3")


@pytest.mark.parametrize(("pending", "rate"), [(1, "99.9"), (0, "100")])
def test_it_is_not_whole_while_something_is_pending(pending: int, rate: str) -> None:
    """[04-01-S228] 還有待審時覆蓋率最多九十九點九."""
    assert coverage_rate(units=3_000, pending=pending) == Decimal(rate)


# --- 已完成 -------------------------------------------------------------------------------


def test_completed_needs_all_three() -> None:
    done = {"units": 3, "pending": 0, "disputed": 0, "open_slots": 0}
    missing = ({"units": 0}, {"pending": 1}, {"disputed": 1}, {"open_slots": 97})

    assert is_completed(**done)
    assert [is_completed(**(done | each)) for each in missing] == [False] * 4


# --- 一致性指標 ----------------------------------------------------------------------------


@dataclass(frozen=True)
class _Round:
    """A round of the current cycle as it is stored; what has a value reaches 0.8 or does not."""

    round_no: int
    values: Mapping[str, float | None]
    iaa_status: str = "done"
    without: Sequence[str] = field(default=())

    @property
    def output_types(self) -> Sequence[str]:
        return tuple(self.values)

    @property
    def result(self) -> Mapping[str, Any] | None:
        if self.iaa_status != "done":
            return None
        entries = [{"output_key": key, "value": value} for key, value in self.values.items()]
        return {"per_output": entries}

    @property
    def targets(self) -> Mapping[str, Any]:
        return {
            key: {
                "metric": None if key in self.without else {"en": "Made up"},
                "threshold": None if key in self.without else 0.8,
            }
            for key in self.values
        }


def _targets(*keys: str, without: Sequence[str] = ()) -> list[AgreementTarget]:
    return [
        AgreementTarget(key, None, override=None, threshold=None if key in without else 0.8)
        for key in keys
    ]


TWO_OF_THREE = _Round(1, dict(zip(THREE, (0.9, 0.85, 0.2), strict=True)))
STILL_GOING = _Round(2, dict.fromkeys(THREE), iaa_status="pending")

CASES: Mapping[str, tuple[Sequence[AgreementTarget], Sequence[_Round], SummaryAgreement | None]] = {
    "three, two of them met, and R2 goes on": (
        _targets(*THREE),
        [TWO_OF_THREE, STILL_GOING],
        _passed(2, 3),
    ),
    "a new cycle whose round is not computed": (
        _targets(*THREE),
        [_Round(1, dict.fromkeys(THREE), iaa_status="pending")],
        UNAVAILABLE,
    ),
    "no cycle": (_targets(*THREE), [], UNAVAILABLE),
    "one, the later round counts": (
        _targets("alpha"),
        [_Round(1, {"alpha": 0.62}), _Round(2, {"alpha": 0.8149})],
        _value(0.8149),
    ),
    "one, below its threshold": (_targets("alpha"), [_Round(1, {"alpha": 0.62})], _value(0.62)),
    "one, exactly nothing in common": (_targets("alpha"), [_Round(1, {"alpha": 0})], _value(0)),
    "one that could not be computed": (
        _targets("alpha"),
        [_Round(1, {"alpha": None})],
        UNAVAILABLE,
    ),
    "one that is not measured": (
        _targets("alpha", without=["alpha"]),
        [_Round(1, {"alpha": None}, without=["alpha"])],
        None,
    ),
    "none of two is measured": (
        _targets("alpha", "beta", without=["alpha", "beta"]),
        [],
        None,
    ),
    "one is measured and one is not": (
        _targets("alpha", "beta", without=["beta"]),
        [_Round(1, {"alpha": 0.9, "beta": None}, without=["beta"])],
        _passed(1, 1),
    ),
    "neither of two could be computed": (
        _targets("alpha", "beta"),
        [_Round(1, {"alpha": None, "beta": None})],
        _passed(0, 2),
    ),
    "R2 failed": (
        _targets(*THREE),
        [TWO_OF_THREE, _Round(2, dict.fromkeys(THREE), iaa_status="failed")],
        _passed(2, 3),
    ),
}


@pytest.mark.parametrize("case", CASES)
def test_the_agreement_is_that_of_the_last_computed_round(case: str) -> None:
    """Scenarios: 好幾種輸出類型的 IAA 寫達標數, 一種有門檻加一種沒有, 計算失敗的回合不算算完."""
    targets, rounds, expected = CASES[case]

    assert summary_agreement(targets, rounds) == expected
    # Whatever order the rounds come in.
    assert summary_agreement(targets, [*reversed(rounds)]) == expected


def test_what_the_output_types_are_called_changes_nothing() -> None:
    """Hard Rule 5: a type nobody has heard of is written the same way."""
    told = [
        summary_agreement(_targets(*keys), [_Round(1, dict.fromkeys(keys, 0.9))])
        for keys in (("single_label",), ("probe_output",), THREE, ("probe_output", "x", "y"))
    ]

    assert told == [_value(0.9)] * 2 + [_passed(3, 3)] * 2


def test_a_round_without_its_thresholds_is_an_error() -> None:
    """It must not read as "nothing is measured"."""
    broken = _Round(1, {"beta": 0.9})

    class Broken(_Round):
        output_types = ("alpha",)

    with pytest.raises(LookupError):
        summary_agreement(_targets("alpha"), [Broken(1, broken.values)])
