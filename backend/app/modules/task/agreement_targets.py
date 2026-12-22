"""The threshold that is in force for each output type of a task (iaa-metric-registry D5).

``effective_targets`` is the only place that computes it: whoever judges, records or shows a
threshold calls it, so they all read the same number. Pure functions; nothing here reads the
database or knows an output type by its key (Hard Rule 5).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.modules.task.output_types import IaaMetric, OutputTypeCatalog

__all__ = ["AgreementTarget", "effective_targets"]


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
