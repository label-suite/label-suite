"""How far one run is, and what ending it needs (system-design §五種數字).

``trial_conditions`` decides whether a dry-run round is over and ``official_conditions`` whether
the task can be completed. The overview shows their result, the completion check and completing
the task act on it, so the three never disagree. Pure functions over counts of one run: nothing
here reads the database, an answer or an output type (Hard Rules 5 and 6).
"""

from dataclasses import dataclass

from app.modules.task.schemas import ProgressConditionKey

__all__ = [
    "ProgressCondition",
    "ReviewCounts",
    "RunProgress",
    "official_conditions",
    "review_data_exists",
    "trial_conditions",
]


@dataclass(frozen=True, slots=True)
class ReviewCounts:
    """What the reviews of one run have left open.

    Attributes:
        pending_review: Submitted units whose review was not submitted yet.
        disputed: Units with a dispute that is not settled, the ones that only wait for the
            exception pool included.
        exceptions: Items of the exception pool nobody handled yet.
    """

    pending_review: int
    disputed: int
    exceptions: int


@dataclass(frozen=True, slots=True)
class RunProgress:
    """What is left of one run; excluded slots are in none of the numbers.

    Attributes:
        unassigned: Slots nobody holds and nobody submitted.
        unsubmitted: Slots somebody holds and has not submitted.
        submitted: Submitted slots.
        pending_review: See ``ReviewCounts``.
        disputed: See ``ReviewCounts``.
        exceptions: See ``ReviewCounts``.
    """

    unassigned: int
    unsubmitted: int
    submitted: int
    pending_review: int
    disputed: int
    exceptions: int


@dataclass(frozen=True, slots=True)
class ProgressCondition:
    """One condition of ending a run.

    Attributes:
        key: Which condition it is.
        met: Whether it holds.
        actual: How much is left, or ``None`` when that is unknown or not a number.
    """

    key: ProgressConditionKey
    met: bool
    actual: int | None


def _none_left(key: ProgressConditionKey, left: int | None) -> ProgressCondition:
    return ProgressCondition(key, left == 0, left)


def _review_conditions(progress: RunProgress | None) -> tuple[ProgressCondition, ...]:
    return (
        _none_left("reviewsFinalized", None if progress is None else progress.pending_review),
        _none_left("disputesResolved", None if progress is None else progress.disputed),
        _none_left("exceptionsResolved", None if progress is None else progress.exceptions),
    )


def trial_conditions(progress: RunProgress | None) -> tuple[ProgressCondition, ...]:
    """Return the five conditions of ending a dry-run round, met or not, in a fixed order.

    Args:
        progress: The round's numbers; ``None`` when they cannot be read, which meets nothing.
    """
    return (
        _none_left("assignedWork", None if progress is None else progress.unassigned),
        _none_left("submittedWork", None if progress is None else progress.unsubmitted),
        *_review_conditions(progress),
    )


def official_conditions(
    progress: RunProgress | None, iaa_status: str | None
) -> tuple[ProgressCondition, ...]:
    """Return the five conditions of completing the task, met or not, in a fixed order.

    Unassigned work counts as not submitted here: completing has no condition of its own for it.

    Args:
        progress: The official run's numbers; ``None`` when they cannot be read.
        iaa_status: The latest round's stored computation status; ``None`` without a round,
            which counts as ready.
    """
    left = None if progress is None else progress.unassigned + progress.unsubmitted
    return (
        _none_left("submittedWork", left),
        *_review_conditions(progress),
        ProgressCondition("qualityReady", iaa_status in (None, "done"), None),
    )


def review_data_exists(progress: RunProgress) -> bool:
    """Return whether the review numbers of a run say anything yet.

    Before the first submission there is nothing to review, so showing zero reviews left would
    read as done. A run whose work was all excluded has nothing to wait for: zero is right.
    Only for showing the numbers; the completion check counts zeros as they are.
    """
    return progress.submitted > 0 or progress.unassigned + progress.unsubmitted == 0
