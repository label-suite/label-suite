"""The threshold that is in force for each output type of a task (iaa-metric-registry D5).

``effective_targets`` is the only place that computes it: whoever judges, records or shows a
threshold calls it, so they all read the same number. ``check_agreement_thresholds`` checks
the target thresholds a caller wants to store against its result, and ``threshold_resets``
tells which change once they are all cleared. Pure functions; nothing here reads the
database or knows an output type by its key (Hard Rule 5).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.modules.task.output_types import IaaMetric, OutputTypeCatalog
from app.modules.task.schemas import TaskAgreementThresholdEntry
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "AgreementTarget",
    "ThresholdReset",
    "check_agreement_thresholds",
    "effective_targets",
    "reset_key",
    "threshold_resets",
]


@dataclass(frozen=True)
class AgreementTarget:
    """What one output type of a task is measured by.

    Attributes:
        output_type: The output type's catalog key.
        metric: The registered metric; ``None`` when there is no automatic metric.
        override: The target threshold the project leader filled in, as stored; ``None``
            when none was. It says nothing about whether it is in force.
        threshold: The threshold in force; ``None`` means there is none, and a caller must
            not put a number in its place.
    """

    output_type: str
    metric: IaaMetric | None
    override: float | None
    threshold: float | None


@dataclass(frozen=True)
class ThresholdReset:
    """One threshold in force that changes when the task's target thresholds are cleared.

    Attributes:
        output_type: The output type's catalog key.
        current: The target threshold filled in, as stored.
        after: The registered default, in force afterwards.
    """

    output_type: str
    current: float
    after: float


def reset_key(output_type: str) -> str:
    """Return the ``reset_setting_keys`` mark of ``output_type``'s target threshold."""
    return f"target_agreement_overrides.{output_type}"


def _target(catalog: OutputTypeCatalog, key: str, override: float | None) -> AgreementTarget:
    metric = catalog.iaa_metric(key)
    default = None if metric is None else metric.default_threshold
    # Compare with None, not truthiness: 0 is a filled-in value and a legal default.
    threshold = default if default is None or override is None else override
    return AgreementTarget(output_type=key, metric=metric, override=override, threshold=threshold)


def effective_targets(
    catalog: OutputTypeCatalog, output_types: Sequence[str], overrides: Mapping[str, float]
) -> tuple[AgreementTarget, ...]:
    """Return the threshold in force for each output type.

    The project leader's value wins over the default, and 0 is a value. An output type
    without a default threshold has no threshold at all, even when an old value is stored.

    Args:
        catalog: The registry of metrics and default thresholds.
        output_types: The task's output types; one that the catalog does not list has no
            metric and no threshold.
        overrides: The stored target thresholds by output type; entries for output types
            that are not in ``output_types`` are ignored.

    Returns:
        One target per output type, in the order given.
    """
    return tuple(_target(catalog, key, overrides.get(key)) for key in output_types)


def check_agreement_thresholds(
    entries: Sequence[TaskAgreementThresholdEntry], targets: Sequence[AgreementTarget]
) -> list[CreateProblem]:
    """Return every problem of the target thresholds a caller sent.

    An entry has at most one problem, the first that holds: its output type takes no target
    threshold (it is not in the task or has no default), an earlier entry already named it,
    or its number is not from 0 to 1. The path holds the entry's position in ``entries``,
    which is not its position among the task's output types.

    Args:
        entries: The whole list as sent, in that order.
        targets: What ``effective_targets`` returns for the task.

    Returns:
        The problems in the order of ``entries``; empty when every entry can be stored.
    """
    allowed = {target.output_type for target in targets if target.threshold is not None}
    seen: set[str] = set()
    problems: list[CreateProblem] = []
    for position, entry in enumerate(entries):
        path = ("agreementThresholds", position)
        if entry.output_type not in allowed:
            problems.append(CreateProblem((*path, "outputType"), "threshold_not_allowed"))
        elif entry.output_type in seen:
            problems.append(CreateProblem((*path, "outputType"), "duplicate"))
        elif not 0 <= entry.target_threshold <= 1:
            problems.append(CreateProblem((*path, "targetThreshold"), "threshold_out_of_range"))
        seen.add(entry.output_type)
    return problems


def threshold_resets(
    catalog: OutputTypeCatalog, output_types: Sequence[str], overrides: Mapping[str, float]
) -> tuple[ThresholdReset, ...]:
    """Return the thresholds in force that change when every target threshold is cleared.

    Args:
        catalog: The registry of metrics and default thresholds.
        output_types: The output types the task keeps.
        overrides: The stored target thresholds by output type.

    Returns:
        One reset per threshold that changes, in the order given. A target equal to its
        default and one without a default change nothing in force.
    """
    pairs = zip(
        effective_targets(catalog, output_types, overrides),
        effective_targets(catalog, output_types, {}),
        strict=True,
    )
    return tuple(
        ThresholdReset(now.output_type, now.threshold, cleared.threshold)
        for now, cleared in pairs
        if now.threshold is not None
        and cleared.threshold is not None
        and now.threshold != cleared.threshold
    )
