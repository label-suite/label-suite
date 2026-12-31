"""How counts of a run become a reviewer's task summary (spec 04-01 §審核員的任務摘要).

Pure functions; ``service/review_summary.py`` is their only user, so that the list and the dashboard
say the same. How many output types a task has decides which form its agreement is written in, never
what one is called (Hard Rule 5), and whether a threshold is reached is judged by
``round_agreement`` alone.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Literal, Protocol

from app.modules.task.agreement_targets import AgreementTarget
from app.modules.task.annotator_work_rules import completion_rate
from app.modules.task.round_agreement import round_agreement

__all__ = [
    "StoredRound",
    "SummaryAgreement",
    "coverage_rate",
    "is_completed",
    "summary_agreement",
]


class StoredRound(Protocol):
    """What is needed of a trial round; ``TrialRoundRow`` has it."""

    @property
    def round_no(self) -> int:
        """Its number within the cycle."""

    @property
    def iaa_status(self) -> str:
        """Its stored computation status."""

    @property
    def output_types(self) -> Sequence[str]:
        """The output types its cycle froze."""

    @property
    def result(self) -> Mapping[str, Any] | None:
        """Its stored result."""

    @property
    def targets(self) -> Mapping[str, Any]:
        """The metric and the threshold of each output type its publication froze."""


@dataclass(frozen=True, slots=True)
class SummaryAgreement:
    """How far the annotators agree, in the one form it is written in.

    Attributes:
        kind: Which form.
        value: The value as computed; only of a ``value``.
        met_count: How many output types reach their threshold; only of ``passed``.
        threshold_count: How many have one; only of ``passed``.
    """

    kind: Literal["value", "passed", "unavailable"]
    value: float | None = None
    met_count: int | None = None
    threshold_count: int | None = None


def coverage_rate(*, units: int, pending: int) -> Decimal:
    """Return which part of the units is not pending any more, in percent; 0 without any.

    It is rounded as an annotator's completion rate is.
    """
    return completion_rate(units - pending, units) if units else Decimal(0)


def is_completed(*, units: int, pending: int, disputed: int, open_slots: int) -> bool:
    """Return whether the work of a run is done.

    Args:
        units: All review units.
        pending: Those nobody has reviewed.
        disputed: Those in dispute.
        open_slots: The slots nobody has submitted, held or not; what was excluded is none.
    """
    return units > 0 and pending == disputed == open_slots == 0


def summary_agreement(
    targets: Sequence[AgreementTarget], rounds: Sequence[StoredRound]
) -> SummaryAgreement | None:
    """Return the agreement of the last round that was computed.

    Args:
        targets: The threshold in force of each output type of the task.
        rounds: The rounds of the task's current cycle, in any order; none without one.

    Returns:
        ``None`` when no output type has a threshold, and there is nothing to write then.

    Raises:
        LookupError: The round lacks what its publication froze; the data is broken.
    """
    if all(target.threshold is None for target in targets):
        return None
    computed = [each for each in rounds if each.iaa_status == "done"]
    if not computed:
        return SummaryAgreement("unavailable")
    last = max(computed, key=lambda each: each.round_no)
    agreement = round_agreement(last.output_types, last.result, last.targets)
    if len(targets) > 1:
        return SummaryAgreement(
            "passed",
            met_count=agreement.met_count,
            threshold_count=agreement.threshold_count,
        )
    [output] = agreement.outputs
    if output.value is None:
        return SummaryAgreement("unavailable")
    return SummaryAgreement("value", value=output.value)
