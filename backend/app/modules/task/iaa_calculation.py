"""The trial-round IAA calculation contract (iaa-calculation-interface design D5).

One calculation covers one output type of one trial round and ends in exactly one of three
ways: an ``IaaOutcome`` (a finite value, or "cannot be computed" with a reason code), a
``TransientIaaError`` worth retrying, or a ``PermanentIaaError``. Metric names, thresholds
and pass or fail decisions are not part of the contract, and neither is the ground truth: no
argument carries it and an implementation must not read it (Hard Rule 6).

The value objects shared by the services, the repository and the Celery task live here as
well, because a repository must not import a service.
"""

import math
import re
import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any, Literal, Protocol

from sqlalchemy.orm import Session

__all__ = [
    "ATTEMPT_LIMIT",
    "CALCULATOR_UNAVAILABLE",
    "COMPUTE_ROUND_IAA_TASK",
    "IAA_LOGGER_NAME",
    "INTERNAL_ERROR",
    "NOT_RECORDED",
    "OVERDUE",
    "QUEUE_UNAVAILABLE",
    "RETRIES_EXHAUSTED",
    "ROUND_UNAVAILABLE",
    "IaaCalculator",
    "IaaOutcome",
    "IaaRequest",
    "IaaRound",
    "IaaTarget",
    "IaaTicket",
    "PermanentIaaError",
    "TransientIaaError",
    "attempt_key",
    "exc_type_name",
]

COMPUTE_ROUND_IAA_TASK = "app.modules.task.tasks.compute_round_iaa"
"""The registered name of the Celery task that computes one round."""

ATTEMPT_LIMIT = timedelta(seconds=300)
"""The hard time limit of one attempt: whatever worker began it earlier is gone."""

IAA_LOGGER_NAME = "app.modules.task.iaa"
"""The logger every IAA line is written to: job id, outcome, attempt, reason, exception type."""

NOT_RECORDED = "not_recorded"
"""The log reason when a failure could not be written; the daily clean-up ends the job."""

# The fixed ``submission.failure_code`` vocabulary. An implementation adds its own codes
# through ``PermanentIaaError``.
QUEUE_UNAVAILABLE = "queue_unavailable"
"""The first message or an automatic retry could not be handed to the queue."""
CALCULATOR_UNAVAILABLE = "calculator_unavailable"
"""An output type has no implementation and the stand-in is off."""
ROUND_UNAVAILABLE = "round_unavailable"
"""The round, its run or its config version was not found when the job ran."""
RETRIES_EXHAUSTED = "retries_exhausted"
"""Every automatic retry ended in a transient failure."""
OVERDUE = "overdue"
"""The job had not finished an hour after it was created."""
INTERNAL_ERROR = "internal_error"
"""An unexpected exception; only its type is logged."""

_REASON = re.compile(r"[a-z][a-z0-9_]{0,63}")


def attempt_key(attempt: int) -> str:
    """Return the ``submission.idempotency_key`` of a run's ``attempt``-th job, from 1."""
    return f"iaa:{attempt}"


def exc_type_name(error: BaseException | None) -> str:
    """Return the only thing a log line may say of an exception: its type, or ``-``."""
    return "-" if error is None else f"{type(error).__module__}.{type(error).__qualname__}"


def _checked_reason(reason: str) -> str:
    """Return ``reason`` when it is a code; the error never quotes what was passed."""
    if _REASON.fullmatch(reason) is None:
        raise ValueError(
            "an IAA reason must be a code: a lower-case letter, then up to 63 lower-case "
            "letters, digits or underscores"
        )
    return reason


@dataclass(frozen=True)
class IaaRound:
    """The identifiers of the trial round being computed; plain values, no ORM object.

    Attributes:
        task_id: The task the round belongs to.
        trial_round_id: The trial round.
        task_run_id: The dry run that produced the round's annotations.
        config_version_id: The config version frozen by the round's publish cycle.
    """

    task_id: uuid.UUID
    trial_round_id: uuid.UUID
    task_run_id: uuid.UUID
    config_version_id: uuid.UUID


@dataclass(frozen=True)
class IaaRequest:
    """What one calculation is asked for: one output type of one round.

    Attributes:
        round: The round being computed.
        output_key: The output type's key in the frozen config.
        output_config: The output type's part of the frozen config, passed on unread.
        config: The whole frozen config, for what the items look like.
    """

    round: IaaRound
    output_key: str
    output_config: Mapping[str, Any]
    config: Mapping[str, Any]


def _check_finite(value: float | None) -> None:
    if value is not None and not math.isfinite(value):
        raise ValueError("an IAA value must be a finite number")


@dataclass(frozen=True)
class IaaTarget:
    """The result of one label or one dimension; exactly one of ``path`` and ``dimension``.

    Attributes:
        status: ``excluded`` is a label that was chosen too rarely to count.
        value: The value of a computed target, else ``None``.
        uncomputable_reason: The reason code of every other one.
        path: The whole path of a label.
        dimension: The name of a dimension.
        positive_count: How often a label was chosen.

    Raises:
        ValueError: The attributes do not fit together, or the value is not finite. The message
            quotes none of them.
    """

    status: Literal["computed", "uncomputable", "excluded"]
    value: float | None = field(repr=False)
    uncomputable_reason: str | None
    path: tuple[str, ...] | None = field(default=None, repr=False)
    dimension: str | None = field(default=None, repr=False)
    positive_count: int | None = None

    def __post_init__(self) -> None:
        """Reject anything that is not one definite result of one target."""
        if (self.path is None) == (self.dimension is None):
            raise ValueError("an IAA target is either a label or a dimension")
        computed = self.status == "computed"
        if computed != (self.value is not None) or computed != (self.uncomputable_reason is None):
            raise ValueError("a computed IAA target has a value, and any other has a reason")
        _check_finite(self.value)
        if self.uncomputable_reason is not None:
            _checked_reason(self.uncomputable_reason)


@dataclass(frozen=True)
class IaaOutcome:
    """The definite result of one output type; "cannot be computed" counts as computed.

    Attributes:
        value: The computed value, or ``None`` when it cannot be computed.
        uncomputable_reason: The reason code when there is no value, else ``None``.
        input_digest: Hex SHA-256 of what the result was computed from; holds no answer.
        std: The spread between the pairs of annotators, when there is one.
        annotator_count: How many annotators have a valid answer, when it is known.
        item_count: How many items have one, when it is known.
        targets: The labels or dimensions the value is the mean of, if any.

    Raises:
        ValueError: Both or neither of ``value`` and ``uncomputable_reason`` are set, the
            value or the spread is NaN or infinite, or the reason is not a code. The message
            quotes none of them.
    """

    value: float | None
    uncomputable_reason: str | None
    input_digest: str
    std: float | None = None
    annotator_count: int | None = None
    item_count: int | None = None
    targets: tuple[IaaTarget, ...] = ()

    def __post_init__(self) -> None:
        """Reject anything that is not exactly one definite result."""
        if (self.value is None) == (self.uncomputable_reason is None):
            raise ValueError("an IAA outcome holds either a value or a reason, never both")
        _check_finite(self.value)
        _check_finite(self.std)
        if self.uncomputable_reason is not None:
            _checked_reason(self.uncomputable_reason)


@dataclass(frozen=True)
class IaaTicket:
    """A requested computation, handed from the request to its dispatch after the commit.

    Attributes:
        submission_id: The job to compute.
        created: Whether this request created the job; ``False`` when it already existed.
    """

    submission_id: uuid.UUID
    created: bool


class _IaaError(Exception):
    """Base of both errors; ``args`` is empty, so Celery's records print no content.

    Args:
        reason: The reason code, kept as the ``reason`` attribute.

    Raises:
        ValueError: ``reason`` is not a code; the message does not quote it.
    """

    def __init__(self, reason: str) -> None:
        super().__init__()
        self.reason = _checked_reason(reason)

    def __reduce__(self) -> tuple[Any, ...]:
        """Pickle by the reason, since ``args`` is deliberately empty."""
        return (type(self), (self.reason,))


class TransientIaaError(_IaaError):
    """The calculation could not finish this time; worth an automatic retry."""


class PermanentIaaError(_IaaError):
    """The calculation cannot succeed; ``reason`` becomes the round's failure code."""


class IaaCalculator(Protocol):
    """One IAA algorithm, chosen per output type by ``IaaCalculatorSelector``.

    Attributes:
        algorithm_version: The algorithm's identifier and version, stored with the result.
    """

    algorithm_version: str

    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome:
        """Compute one output type of one round.

        Args:
            db: The worker's session, for reading the round's annotations. The
                implementation only reads: it neither writes nor commits.
            request: The round and the output type.

        Returns:
            The definite result.

        Raises:
            TransientIaaError: Trying again later may succeed.
            PermanentIaaError: Trying again will not help.
        """
        ...
