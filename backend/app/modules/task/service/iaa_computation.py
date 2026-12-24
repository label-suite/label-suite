"""Computing the IAA of one trial round in the worker (iaa-calculation-interface design D6).

``run`` starts the job in a short transaction, reads what to compute, computes every output
type and then writes the job, the round and the result in one transaction. The session is
rolled back once before the computing loop and once after it: a calculation may take
minutes and may query on its own, and neither its reads nor ours may keep a transaction
open that long or leak into the final write. Whether the attempt still counts is decided by
the conditional writes, not by a snapshot.

The order and the number of outputs come from the config frozen by the round's publish
cycle, and no output type is named here (Hard Rule 5). The ground truth is never read (Hard
Rule 6). Retrying and logging belong to the Celery task.
"""

import hashlib
import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime
from enum import StrEnum
from typing import Any

from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.orm import Session

from app.core.clock import Clock, utc_now
from app.core.db import is_write_conflict
from app.modules.task.iaa_calculation import (
    INTERNAL_ERROR,
    ROUND_UNAVAILABLE,
    IaaOutcome,
    IaaRequest,
    IaaTarget,
    PermanentIaaError,
    TransientIaaError,
)
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.repository import (
    IaaAttemptRepository,
    IaaJobContext,
    IaaJobRepository,
    IaaResultValues,
)

__all__ = ["RESULT_SCHEMA_VERSION", "IaaComputationService", "IaaRunOutcome"]

RESULT_SCHEMA_VERSION = 2
"""The format of ``result_payload`` this version writes (data-table-dictionary)."""


class IaaRunOutcome(StrEnum):
    """How one attempt ended when it did not fail."""

    DONE = "done"
    STALE = "stale"


def _as_iaa_error(error: Exception) -> TransientIaaError | PermanentIaaError:
    """Return ``error`` as one of the two IAA errors, keeping none of its text."""
    if isinstance(error, TransientIaaError | PermanentIaaError):
        return error
    if isinstance(error, SoftTimeLimitExceeded):
        return TransientIaaError("time_limit")
    if is_write_conflict(error):
        return TransientIaaError("write_conflict")
    if isinstance(error, OperationalError | InterfaceError):
        return TransientIaaError("database_unavailable")
    return PermanentIaaError(INTERNAL_ERROR)


def _attempt_id(message_id: str | None, retries: int) -> str | None:
    """Return what tells an attempt from the others: a retry has the id of its message."""
    return f"{message_id}#{retries}" if message_id and retries else message_id


def _digest(parts: Sequence[str]) -> str:
    return hashlib.sha256("|".join(parts).encode()).hexdigest()


def _entry(output_key: str, algorithm_version: str, outcome: IaaOutcome) -> dict[str, Any]:
    """Return one ``per_output`` entry of the result payload."""
    return {
        "output_key": output_key,
        "status": "uncomputable" if outcome.value is None else "computed",
        "value": outcome.value,
        "uncomputable_reason": outcome.uncomputable_reason,
        "algorithm_version": algorithm_version,
        "std": outcome.std,
        "annotator_count": outcome.annotator_count,
        "item_count": outcome.item_count,
        "targets": [_target(target) for target in outcome.targets],
    }


def _target(target: IaaTarget) -> dict[str, Any]:
    """Return one label or dimension; its name is a value and never a key."""
    if target.dimension is None:
        name: dict[str, Any] = {"path": list(target.path or ())}
    else:
        name = {"dimension": target.dimension}
    count = {} if target.positive_count is None else {"positive_count": target.positive_count}
    return {
        **name,
        "status": target.status,
        "value": target.value,
        "uncomputable_reason": target.uncomputable_reason,
        **count,
    }


class IaaComputationService:
    """Computes one job and moves it and its round together.

    Args:
        db: The worker's sync session; this service commits it.
        selector: Chooses the implementation of each output type.
        clock: The current UTC time.

    Attributes:
        started_at: When the attempt of ``run`` began, by the database's clock; ``None`` when it
            did not begin. It tells the attempt from every other one.
    """

    def __init__(
        self, db: Session, selector: IaaCalculatorSelector, *, clock: Clock = utc_now
    ) -> None:
        self._db = db
        self._selector = selector
        self._clock = clock
        self._jobs = IaaJobRepository(db)
        self._attempts = IaaAttemptRepository(db)
        self.started_at: datetime | None = None

    def run(
        self, submission_id: uuid.UUID, celery_task_id: str | None, *, retries: int = 0
    ) -> IaaRunOutcome:
        """Compute the job's round and store the complete result.

        Side effects:
            Commits once when the job starts and once when everything is written. An error
            leaves the job running and the round waiting, with no result.

        Args:
            submission_id: The job.
            celery_task_id: The id of the message being handled; its retries have the same.
            retries: How many attempts came before this one.

        Returns:
            ``DONE``, or ``STALE`` when the job had ended before this attempt started, is being
            computed by another one, or ended or was taken over while it was computing; a stale
            attempt changes nothing.

        Raises:
            TransientIaaError: The calculator asked for a retry, the soft time limit was
                reached, or the database was unavailable or refused a concurrent write.
            PermanentIaaError: The calculator refused, an output type has no calculator, the
                round was not found, or an unexpected error (its ``__cause__``) occurred.
                The caller records the failure with ``fail``.
        """
        try:
            return self._run(submission_id, celery_task_id, retries)
        except Exception as error:
            known = _as_iaa_error(error)
            if known is error:
                raise
            raise known from error

    def on(self, db: Session) -> "IaaComputationService":
        """Return the same attempt over another session, once this one is closed."""
        moved = IaaComputationService(db, self._selector, clock=self._clock)
        moved.started_at = self.started_at
        return moved

    def may_retry(self, submission_id: uuid.UUID) -> bool:
        """Return whether nobody else ended the job or took it over since this attempt began.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The job could not be read.
        """
        if self.started_at is None:
            return True
        return self._attempts.is_held(submission_id, self.started_at)

    def fail(self, submission_id: uuid.UUID, code: str) -> bool:
        """Fail a job together with its round, unless another attempt has it.

        Args:
            submission_id: The job.
            code: The failure code.

        Returns:
            Whether the job was failed; ``False`` when it had already ended or was taken over.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The failure could not be written.
        """
        failed = self._attempts.fail_attempt(submission_id, self.started_at, code, self._clock())
        self._db.commit()
        return failed

    def _run(
        self, submission_id: uuid.UUID, celery_task_id: str | None, retries: int
    ) -> IaaRunOutcome:
        *earlier, message = [_attempt_id(celery_task_id, number) for number in range(retries + 1)]
        started_at = self._attempts.start(
            submission_id, message, earlier=[each for each in earlier if each]
        )
        self.started_at = started_at
        self._db.commit()
        if started_at is None:
            return IaaRunOutcome.STALE
        context = self._jobs.context(submission_id)
        if context is None:
            raise PermanentIaaError(ROUND_UNAVAILABLE)
        self._db.rollback()
        result = self._compute(context)
        self._db.rollback()
        if not self._jobs.complete(context, result, self._clock(), started_at=started_at):
            self._db.rollback()
            return IaaRunOutcome.STALE
        self._db.commit()
        return IaaRunOutcome.DONE

    def _outputs(self, context: IaaJobContext) -> list[tuple[str, Mapping[str, Any]]]:
        """Return the output types to compute, in the frozen config's order."""
        payload = context.config_payload
        fragments: Mapping[str, Any] = payload.get("output_configs") or {}
        return [(key, fragments.get(key) or {}) for key in payload["outputs"]]

    def _compute(self, context: IaaJobContext) -> IaaResultValues:
        entries: list[dict[str, Any]] = []
        digests: list[str] = []
        for key, config in self._outputs(context):
            calculator = self._selector.for_output(key)
            if calculator is None:
                continue
            request = IaaRequest(context.round, key, config, context.config_payload)
            outcome = calculator.calculate(self._db, request)
            entries.append(_entry(key, calculator.algorithm_version, outcome))
            digests.append(f"{key}:{outcome.input_digest}")
        versions = sorted({entry["algorithm_version"] for entry in entries})
        return IaaResultValues(
            result_schema_version=RESULT_SCHEMA_VERSION,
            algorithm_version=",".join(versions) or "none",
            input_digest=_digest(digests),
            result_payload={"per_output": entries},
        )
