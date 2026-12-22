"""Whether a dry-run round met the thresholds it was published with (system-design §讀取, L8).

``round_agreement`` is the only place that judges it, so whoever shows a round says the same.
The metric and the threshold come from the snapshot of the round's publication: changing the
settings later never changes an earlier round. A pure function over stored results; nothing
here reads the database or knows an output type by its key (Hard Rule 5). What it returns is
for project leaders and reviewers only (Hard Rule 6).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.modules.task.schemas import AgreementResult, OutputAgreementStatus

__all__ = ["OutputAgreement", "RoundAgreement", "round_agreement"]


@dataclass(frozen=True, slots=True)
class OutputAgreement:
    """One output type's agreement in one round.

    Attributes:
        output_type: The output type's key.
        status: Whether there is a value, and why not.
        value: The value as computed, not rounded; ``None`` without one.
        std: The stored standard deviation, or ``None``.
        threshold: The threshold frozen at publication; ``None`` without one.
        met: Whether the value reaches the threshold; ``None`` unless there are both.
    """

    output_type: str
    status: OutputAgreementStatus
    value: float | None
    std: float | None
    threshold: float | None
    met: bool | None


@dataclass(frozen=True, slots=True)
class RoundAgreement:
    """What the agreement of a computed round says.

    Attributes:
        result: ``failed`` when any value is below its threshold, ``passed`` when there are
            thresholds and all are reached, else ``undetermined``.
        met_count: How many output types reach their threshold.
        threshold_count: How many have a threshold, the ones without a value included.
        outputs: Every output type, in the order given.
    """

    result: AgreementResult
    met_count: int
    threshold_count: int
    outputs: tuple[OutputAgreement, ...]


def _output(key: str, entry: Mapping[str, Any], target: Mapping[str, Any]) -> OutputAgreement:
    metric, threshold = target["metric"], target["threshold"]
    if metric is None:
        return OutputAgreement(key, "not_measured", None, None, threshold, None)
    value = entry.get("value")
    return OutputAgreement(
        output_type=key,
        status="uncomputable" if value is None else "computed",
        value=value,
        std=entry.get("std"),
        threshold=threshold,
        met=None if value is None or threshold is None else value >= threshold,
    )


def _result(met: Sequence[bool | None]) -> AgreementResult:
    if False in met:
        return "failed"
    return "passed" if met and all(met) else "undetermined"


def round_agreement(
    output_types: Sequence[str], result: Mapping[str, Any] | None, targets: Mapping[str, Any]
) -> RoundAgreement:
    """Judge every output type of a computed round, and the round.

    Args:
        output_types: The output types the round's cycle froze, in the settings' order.
        result: The stored ``result_payload``; ``None`` counts as one without any entry. An
            output type without an entry could not be computed.
        targets: What the round's publication froze: ``metric`` and ``threshold`` of each
            output type, either of them ``None`` when there is none.

    Returns:
        The agreement of the round.

    Raises:
        LookupError: ``targets`` lacks an output type, its metric or its threshold.
            Publishing always writes them, so the data is broken; it must not read as "no
            threshold".
    """
    entries = {entry["output_key"]: entry for entry in (result or {}).get("per_output", [])}
    outputs = tuple(_output(key, entries.get(key, {}), targets[key]) for key in output_types)
    judged = [output.met for output in outputs if output.threshold is not None]
    return RoundAgreement(
        result=_result(judged),
        met_count=judged.count(True),
        threshold_count=len(judged),
        outputs=outputs,
    )
