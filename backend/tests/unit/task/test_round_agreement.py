"""Whether a round met the thresholds it was published with (spec task-overview "概覽給出每一回合
每種輸出類型的 IAA"; spec 03-03 §每一種輸出類型的 IAA 怎麼寫; system-design §讀取).

The keys are made up on purpose: nothing is decided by the name of an output type (Hard Rule 5).
"""

from typing import Any

import pytest

from app.modules.task.round_agreement import OutputAgreement, RoundAgreement, round_agreement

Case = tuple[float | None, float | None]
"""The value, ``None`` when it could not be computed, and the threshold, ``None`` without one."""


def _target(threshold: float | None, *, metric: bool = True) -> dict[str, Any]:
    names = {"zh-TW": "測試指標", "en": "Test metric"}
    return {"metric": names if metric else None, "threshold": threshold}


def _entry(key: str, value: float | None, **more: Any) -> dict[str, Any]:
    status = "uncomputable" if value is None else "computed"
    return {"output_key": key, "status": status, "value": value, **more}


def _agreement(*cases: Case) -> RoundAgreement:
    """Judge one measured output type per case."""
    keys = [f"type_{position}" for position in range(len(cases))]
    entries = [_entry(key, value) for key, (value, _) in zip(keys, cases, strict=True)]
    targets = {key: _target(threshold) for key, (_, threshold) in zip(keys, cases, strict=True)}
    return round_agreement(keys, {"per_output": entries}, targets)


def _summary(agreement: RoundAgreement) -> tuple[str, int, int]:
    return agreement.result, agreement.met_count, agreement.threshold_count


def test_each_output_type_has_its_own_result() -> None:
    """Scenario: 每一種輸出類型各自的結果."""
    keys = ["reached", "below", "no_value", "no_metric"]
    entries = [_entry("reached", 0.84), _entry("below", 0.71), _entry("no_value", None)]
    targets = {key: _target(0.8) for key in keys[:3]} | {"no_metric": _target(None, metric=False)}

    agreement = round_agreement(keys, {"per_output": entries}, targets)

    assert agreement == RoundAgreement(
        result="failed",
        met_count=1,
        threshold_count=3,
        outputs=(
            OutputAgreement("reached", "computed", 0.84, None, 0.8, True),
            OutputAgreement("below", "computed", 0.71, None, 0.8, False),
            OutputAgreement("no_value", "uncomputable", None, None, 0.8, None),
            OutputAgreement("no_metric", "not_measured", None, None, None, None),
        ),
    )


def test_the_value_is_compared_as_computed() -> None:
    """Scenario: 剛好等於門檻就是達標."""
    agreement = _agreement((0.8, 0.8), (0.79999, 0.8), (0.0, 0.0))

    assert [output.met for output in agreement.outputs] == [True, False, True]
    assert agreement.outputs[1].value == 0.79999


@pytest.mark.parametrize(
    ("cases", "summary"),
    [
        pytest.param(
            [(0.84, 0.8), (0.71, 0.8), (None, 0.8), (0.9, None)], ("failed", 1, 3), id="S370"
        ),
        pytest.param([(0.84, 0.8), (0.9, 0.75)], ("passed", 2, 2), id="S371 all reached"),
        pytest.param([(0.84, 0.8), (None, 0.8)], ("undetermined", 1, 2), id="S371 no value"),
        pytest.param([(0.84, None), (None, None)], ("undetermined", 0, 0), id="S371 no threshold"),
        pytest.param([(0.84, 0.8)], ("passed", 1, 1), id="S376 reached"),
        pytest.param([(0.71, 0.8)], ("failed", 0, 1), id="S376 below"),
        pytest.param([(None, 0.8)], ("undetermined", 0, 1), id="S376 no value"),
        pytest.param([(0.84, None)], ("undetermined", 0, 0), id="S376 no threshold"),
        pytest.param([(0.84, 0.8), (0.2, None)], ("passed", 1, 1), id="only thresholds count"),
        pytest.param([(0.71, 0.8), (None, 0.8)], ("failed", 0, 2), id="below wins over no value"),
    ],
)
def test_the_round_follows_the_types_with_a_threshold(
    cases: list[Case], summary: tuple[str, int, int]
) -> None:
    """The combinations of spec 03-03 S370, S371 and S376."""
    assert _summary(_agreement(*cases)) == summary


def test_a_type_without_a_metric_is_not_measured_whatever_was_stored() -> None:
    """Only the metric frozen at publication decides, not whether there is an entry."""
    result = {"per_output": [_entry("probe_output", 0.9, std=0.1)]}

    agreement = round_agreement(
        ["probe_output"], result, {"probe_output": _target(None, metric=False)}
    )

    assert _summary(agreement) == ("undetermined", 0, 0)
    assert agreement.outputs == (
        OutputAgreement("probe_output", "not_measured", None, None, None, None),
    )


def test_a_type_the_platform_does_not_list_is_judged_like_any_other() -> None:
    result = {"per_output": [_entry("probe_output", 0.9)]}

    agreement = round_agreement(["probe_output"], result, {"probe_output": _target(0.8)})

    assert _summary(agreement) == ("passed", 1, 1)


@pytest.mark.parametrize("result", [None, {"per_output": []}, {"per_output": [_entry("b", 0.9)]}])
def test_a_type_missing_from_the_result_could_not_be_computed(
    result: dict[str, Any] | None,
) -> None:
    (output,) = round_agreement(["a"], result, {"a": _target(0.8)}).outputs

    assert (output.status, output.value, output.met) == ("uncomputable", None, None)


def test_the_outputs_follow_the_settings_and_not_the_result() -> None:
    entries = [_entry("a", 0.1), _entry("b", 0.2)]
    targets = {"a": _target(None), "b": _target(None)}

    agreement = round_agreement(["b", "a"], {"per_output": entries}, targets)

    assert [(output.output_type, output.value) for output in agreement.outputs] == [
        ("b", 0.2),
        ("a", 0.1),
    ]


def test_a_stored_standard_deviation_is_passed_on() -> None:
    result = {"per_output": [_entry("a", 0.9, std=0.0432)]}

    (output,) = round_agreement(["a"], result, {"a": _target(0.8)}).outputs

    assert output.std == 0.0432


@pytest.mark.parametrize("stored", [{}, {"a": {"metric": None}}, {"a": {"threshold": None}}])
def test_a_type_the_publication_did_not_freeze_is_broken_data(stored: dict[str, Any]) -> None:
    """Never read as "no threshold": the round would look undetermined instead of broken."""
    with pytest.raises(LookupError):
        round_agreement(["a"], {"per_output": [_entry("a", 0.9)]}, stored)
