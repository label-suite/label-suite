"""The daily clearing of personal data in the audit log (spec ``audit-log``).

A record's personal data (``audit_events.pii_values``, see ``app.core.audit``) is kept
for 13 calendar months from the moment the record was written. ``AuditPersonalDataPurge``
runs once a day on the worker's sync session: it selects due records oldest first with
``due_personal_data``, clears a batch with ``clear_personal_data``, commits, and stops
starting batches once its time budget is spent, so the next run carries on from the
oldest record still holding personal data. Records are never deleted.

``clear_personal_data`` is the only builder of the one update the ``audit_events``
triggers let through: ``pii_values`` set to SQL ``NULL`` on rows that still hold it. It
does no I/O and does not commit, so any caller runs it in its own transaction, sync or
async.

An account deletion clears the deleted account's personal data at once instead of after
13 months: ``personal_data_of_target`` selects one target's records that still hold
personal data, and the caller clears them with ``clear_personal_data`` batch by batch,
inside the deletion's own transaction, until the selection comes back empty.
"""

import time
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import CursorResult, Select, Update, null, select, update
from sqlalchemy.orm import Session

from app.core.audit import AuditEvent
from app.core.clock import Clock, MonotonicClock, months_before, utc_now

__all__ = [
    "MAX_BATCH_SIZE",
    "AuditPersonalDataPurge",
    "AuditRetentionOutcome",
    "AuditRetentionPolicy",
    "clear_personal_data",
    "due_personal_data",
    "personal_data_of_target",
]

MAX_BATCH_SIZE = 1000
"""The most records one selection or one clearing statement may name."""

_MAX_TARGET_LENGTH = 64
"""``audit_events.target_type`` and ``target_id`` are both ``varchar(64)``."""


@dataclass(frozen=True)
class AuditRetentionPolicy:
    """How long personal data is kept and how a run is paced.

    Attributes:
        retention_months: Calendar months a record keeps its personal data.
        batch_size: Records per batch, one transaction each; 1 to ``MAX_BATCH_SIZE``.
        time_budget: How long one run may keep starting batches.

    Raises:
        ValueError: No months, a batch outside 1 to ``MAX_BATCH_SIZE``, or no time budget.
    """

    retention_months: int = 13
    batch_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)

    def __post_init__(self) -> None:
        """Refuse values a run cannot honour."""
        if self.retention_months < 1:
            raise ValueError("retention_months must be at least 1")
        if not 1 <= self.batch_size <= MAX_BATCH_SIZE:
            raise ValueError("batch_size must be between 1 and 1000")
        if self.time_budget <= timedelta(0):
            raise ValueError("time_budget must be positive")

    def cutoff(self, now: datetime) -> datetime:
        """Return the moment at or before which a record's personal data is due.

        Args:
            now: The run's moment, timezone-aware.

        Returns:
            ``now`` moved back ``retention_months`` calendar months (``months_before``).
        """
        return months_before(now, self.retention_months)


@dataclass(frozen=True)
class AuditRetentionOutcome:
    """What one run did; counts only, so it can go into a log line.

    Attributes:
        cleared: Records whose personal data this run cleared.
        batches: Batches committed.
        complete: Whether the run ran out of due records within its time budget.
    """

    cleared: int
    batches: int
    complete: bool


def due_personal_data(cutoff: datetime, limit: int) -> Select[int]:
    """Return the selection of up to ``limit`` due record IDs, oldest first.

    It reads records that still hold personal data and were written at or before
    ``cutoff``, ordered by ``occurred_at`` then ``id`` (the partial index
    ``ix_audit_events_pii_pending``). No I/O.

    Args:
        cutoff: The due bound, timezone-aware.
        limit: How many IDs at most; 1 to ``MAX_BATCH_SIZE``.

    Raises:
        ValueError: ``cutoff`` has no time zone or ``limit`` is out of range.
    """
    if cutoff.tzinfo is None or cutoff.utcoffset() is None:
        raise ValueError("cutoff must be timezone-aware")
    if not 1 <= limit <= MAX_BATCH_SIZE:
        raise ValueError("limit must be between 1 and 1000")
    return (
        select(AuditEvent.id)
        .where(AuditEvent.pii_values.is_not(None), AuditEvent.occurred_at <= cutoff)
        .order_by(AuditEvent.occurred_at, AuditEvent.id)
        .limit(limit)
    )


def personal_data_of_target(target_type: str, target_id: str, limit: int) -> Select[int]:
    """Return the selection of up to ``limit`` IDs of one target's kept records.

    It reads records whose ``target_type`` and ``target_id`` match and that still hold
    personal data, whatever their age or action, ordered by ``occurred_at`` then ``id``
    (the index on ``target_type``, ``target_id`` and ``occurred_at``). Records already
    cleared are never selected, so selecting and clearing until the selection is empty
    terminates and can be run again. No I/O: the caller executes it in its own
    transaction, sync or async.

    Args:
        target_type: The kind of object, such as ``user``; 1 to 64 characters.
        target_id: The object's identifier as stored; 1 to 64 characters.
        limit: How many IDs at most; 1 to ``MAX_BATCH_SIZE``.

    Raises:
        ValueError: ``target_type`` or ``target_id`` is empty or longer than 64
            characters, or ``limit`` is out of range.
    """
    if not 1 <= len(target_type) <= _MAX_TARGET_LENGTH:
        raise ValueError("target_type must be between 1 and 64 characters")
    if not 1 <= len(target_id) <= _MAX_TARGET_LENGTH:
        raise ValueError("target_id must be between 1 and 64 characters")
    if not 1 <= limit <= MAX_BATCH_SIZE:
        raise ValueError("limit must be between 1 and 1000")
    return (
        select(AuditEvent.id)
        .where(
            AuditEvent.target_type == target_type,
            AuditEvent.target_id == target_id,
            AuditEvent.pii_values.is_not(None),
        )
        .order_by(AuditEvent.occurred_at, AuditEvent.id)
        .limit(limit)
    )


def clear_personal_data(event_ids: Collection[int]) -> Update:
    """Return the update that clears the personal data of the given records.

    ``UPDATE audit_events SET pii_values = NULL WHERE id IN (...) AND pii_values IS NOT
    NULL``: the one update the database lets through. Records already cleared are not
    touched, so running it again is harmless; its ``rowcount`` is the number cleared now.
    No I/O and no commit: the caller executes it in its own transaction.

    Args:
        event_ids: 1 to ``MAX_BATCH_SIZE`` positive record IDs.

    Raises:
        ValueError: No IDs, too many, or one that is not a positive integer.
    """
    ids = list(event_ids)
    if not 1 <= len(ids) <= MAX_BATCH_SIZE:
        raise ValueError("event_ids must hold between 1 and 1000 IDs")
    if not all(type(event_id) is int and event_id > 0 for event_id in ids):
        raise ValueError("event_ids must be positive integers")
    return (
        update(AuditEvent)
        .where(AuditEvent.id.in_(ids), AuditEvent.pii_values.is_not(None))
        .values(pii_values=null())
        .execution_options(synchronize_session=False)
    )


class AuditPersonalDataPurge:
    """Clears personal data past its retention, one transaction per batch.

    Synchronous and blocking: it uses the worker's sync session and must not run on the
    API's event loop. Errors are not caught: the batch in flight is rolled back by the
    session's owner (``worker_session``) and the exception reaches the caller unchanged,
    while the batches already committed stay cleared.

    Args:
        db: The worker's sync session; the caller opens and closes it.
        policy: The retention rules; ``AuditRetentionPolicy()`` when omitted.
        clock: Where "now" comes from, which sets the 13-month cutoff (B13).
        timer: Monotonic seconds that measure the time budget, so a wall-clock jump
            neither ends nor extends a run; ``time.monotonic`` when omitted.
    """

    def __init__(
        self,
        db: Session,
        *,
        policy: AuditRetentionPolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
    ) -> None:
        self._db = db
        self._policy = policy or AuditRetentionPolicy()
        self._clock = clock
        self._timer = timer

    def run(self) -> AuditRetentionOutcome:
        """Clear every due record, oldest first, until none is left or time runs out.

        The time budget is checked after each commit, so a run stops between batches.

        Side effects:
            Sets ``audit_events.pii_values`` to SQL ``NULL`` on due records, committing
            after each batch.

        Returns:
            The counts, and whether the run finished.
        """
        cutoff = self._policy.cutoff(self._clock())
        budget = self._policy.time_budget.total_seconds()
        started = self._timer()
        cleared = batches = 0
        while True:
            ids = list(self._db.scalars(due_personal_data(cutoff, self._policy.batch_size)))
            if not ids:
                return AuditRetentionOutcome(cleared, batches, complete=True)
            # An UPDATE always yields a CursorResult; account's ``rowcount`` helper is
            # out of reach because core never imports a business module.
            result = cast("CursorResult[Any]", self._db.execute(clear_personal_data(ids)))
            self._db.commit()
            cleared += int(result.rowcount)
            batches += 1
            if self._timer() - started >= budget:
                return AuditRetentionOutcome(cleared, batches, complete=False)
