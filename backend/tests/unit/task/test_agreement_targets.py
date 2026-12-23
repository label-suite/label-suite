"""The effective threshold of each output type (iaa-metric-registry sd §生效門檻).

``effective_targets`` is the only place that computes it. The stand-in catalog uses made-up
keys, so nothing here depends on a real output type (Hard Rule 5).
"""

from typing import Any

import pytest

from app.modules.task.agreement_targets import (
    AgreementTarget,
    check_agreement_thresholds,
    effective_targets,
)
from app.modules.task.output_types import IaaMetric, OutputTypeCatalog
from app.modules.task.schemas import TaskAgreementThresholdEntry
from app.modules.task.task_create_rules import CreateProblem
from tests.support.output_entries import LABELS_ANSWER

NAMES = {"zh-TW": "測試指標", "en": "Test metric"}
WITH_DEFAULT = IaaMetric(names=NAMES, default_threshold=0.8)
NOT_CALIBRATED = IaaMetric(names=NAMES, default_threshold=None)


def _entry(key: str, metric: dict[str, Any] | None) -> dict[str, Any]:
    names = {"zh-TW": "名稱", "en": "Name"}
    return {"key": key, "group": "single", "name": names, "iaa_metric": metric, **LABELS_ANSWER}


def _catalog(ready_default: float = 0.8) -> OutputTypeCatalog:
    return OutputTypeCatalog.from_entries(
        [
            _entry("ready", {"name": NAMES, "default_threshold": ready_default}),
            _entry("other", {"name": NAMES, "default_threshold": 0.75}),
            _entry("later", {"name": NAMES}),
            _entry("never", None),
        ]
    )


def test_a_filled_in_target_wins_and_the_default_fills_the_gap() -> None:
    """Scenario: 有填與沒填."""
    targets = effective_targets(_catalog(), ["ready", "other"], {"ready": 0.9})

    assert targets == (
        AgreementTarget("ready", WITH_DEFAULT, override=0.9, threshold=0.9),
        AgreementTarget(
            "other", IaaMetric(names=NAMES, default_threshold=0.75), override=None, threshold=0.75
        ),
    )


def test_zero_counts_as_filled_in() -> None:
    """Scenario: 填 0 也算有填."""
    (target,) = effective_targets(_catalog(), ["ready"], {"ready": 0.0})

    assert target == AgreementTarget("ready", WITH_DEFAULT, override=0.0, threshold=0.0)


def test_a_default_of_zero_is_a_threshold() -> None:
    (target,) = effective_targets(_catalog(ready_default=0), ["ready"], {})

    assert target.threshold == 0.0


@pytest.mark.parametrize(("overrides", "threshold"), [({}, 0.85), ({"ready": 0.9}, 0.9)])
def test_a_changed_default_only_reaches_tasks_that_filled_in_nothing(
    overrides: dict[str, float], threshold: float
) -> None:
    """Scenario: 預設門檻之後改了數字."""
    (target,) = effective_targets(_catalog(ready_default=0.85), ["ready"], overrides)

    assert target.threshold == threshold


def test_without_a_default_there_is_no_threshold() -> None:
    """Scenario: 還沒校準與沒有自動指標的輸出類型."""
    assert effective_targets(_catalog(), ["later", "never"], {}) == (
        AgreementTarget("later", NOT_CALIBRATED, override=None, threshold=None),
        AgreementTarget("never", None, override=None, threshold=None),
    )


@pytest.mark.parametrize("key", ["later", "never", "unlisted"])
def test_a_stored_value_without_a_default_gives_no_threshold(key: str) -> None:
    """Scenario: 存著舊的目標門檻但預設門檻已經拿掉; the stored value is still reported."""
    (target,) = effective_targets(_catalog(), [key], {key: 0.9})

    assert target.override == 0.9
    assert target.threshold is None


def test_an_unlisted_output_type_has_no_metric() -> None:
    assert effective_targets(_catalog(), ["unlisted"], {}) == (
        AgreementTarget("unlisted", None, override=None, threshold=None),
    )


def test_the_order_is_the_order_of_the_input() -> None:
    order = ["never", "other", "ready", "later"]

    targets = effective_targets(_catalog(), order, {"ready": 0.9, "not_in_the_task": 0.5})

    assert [target.output_type for target in targets] == order


def test_the_overrides_are_not_changed() -> None:
    overrides = {"ready": 0.9, "later": 0.4}

    effective_targets(_catalog(), ["ready", "later", "other"], overrides)

    assert overrides == {"ready": 0.9, "later": 0.4}


def test_a_task_without_output_types_has_no_targets() -> None:
    assert effective_targets(_catalog(), [], {"ready": 0.9}) == ()


def _check(*entries: tuple[str, float]) -> list[CreateProblem]:
    """Check ``entries`` against a task with one output type of each state and an old value."""
    targets = effective_targets(
        _catalog(), ["ready", "other", "later", "never"], {"ready": 0.9, "later": 0.4}
    )
    sent = [
        TaskAgreementThresholdEntry.model_validate({"outputType": key, "targetThreshold": value})
        for key, value in entries
    ]
    return check_agreement_thresholds(sent, targets)


@pytest.mark.parametrize("value", [0.0, -0.0, 1.0, 0.755, 1e-7])
def test_a_threshold_from_0_to_1_passes(value: float) -> None:
    assert _check(("ready", value), ("other", value)) == []


def test_an_empty_list_passes() -> None:
    assert _check() == []


@pytest.mark.parametrize("value", [-0.5, 1.0000001, 2, float("inf"), float("-inf"), float("nan")])
def test_a_threshold_outside_0_to_1_is_refused(value: float) -> None:
    assert _check(("ready", value)) == [
        CreateProblem(("agreementThresholds", 0, "targetThreshold"), "threshold_out_of_range")
    ]


@pytest.mark.parametrize("key", ["later", "never", "single", "unlisted", ""])
def test_an_output_type_without_a_default_or_outside_the_task_is_refused(key: str) -> None:
    """Even with an old value stored, and before the number is looked at."""
    assert _check(("ready", 0.5), (key, 7)) == [
        CreateProblem(("agreementThresholds", 1, "outputType"), "threshold_not_allowed")
    ]


def test_each_entry_has_at_most_one_problem_in_the_order_sent() -> None:
    assert _check(("other", 2), ("other", 3), ("never", 0.5), ("never", 0.5), ("ready", -1)) == [
        CreateProblem(("agreementThresholds", 0, "targetThreshold"), "threshold_out_of_range"),
        CreateProblem(("agreementThresholds", 1, "outputType"), "duplicate"),
        CreateProblem(("agreementThresholds", 2, "outputType"), "threshold_not_allowed"),
        CreateProblem(("agreementThresholds", 3, "outputType"), "threshold_not_allowed"),
        CreateProblem(("agreementThresholds", 4, "targetThreshold"), "threshold_out_of_range"),
    ]
