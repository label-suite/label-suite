"""The shared audit log (ADR-008 D6, data-table-dictionary §三 ``audit_events``).

``AuditEvent`` maps ``audit_events``, one table for every module's audited changes. It
lives in ``app.core`` because the core may not import business modules (ADR-003 D13), so
the foreign key to ``users.id`` is declared by name and the account models are never
imported. ``alembic/env.py`` imports this module explicitly, since its model discovery
only walks ``app.modules``.

Rows are append-only with one exception: database triggers on SQLite and PostgreSQL
reject every ``DELETE`` (and ``TRUNCATE`` on PostgreSQL) and every ``UPDATE`` except the
one that clears personal data, turning ``pii_values`` from a value into SQL ``NULL``
while the other ten columns stay exactly as they were. Neither the ORM nor raw SQL can
change or remove a row in any other way once it is written. A correction is a new row.

``AuditRecorder.record`` is the only writer. A caller service builds an ``AuditEntry`` in
the transaction that changes the business data and passes its own session; ``record``
checks the entry against the action registry (``app.core.audit_registry``), keeps only
the fields whose value changed, and adds one ``AuditEvent`` to the session. It never
flushes or commits, so the record lands with the caller's commit or not at all (B4).
``AuditEntryError`` is a programming error in the caller or the registry, never a
refusal a user can fix: it is not an ``AppError`` and must not be turned into a ``4xx``.

Personal data is kept apart: a value of a field registered with ``pii=True`` is written
to ``pii_values`` and its cell in ``payload_summary`` is ``null`` and marked under
``pii`` (``app.core.audit_summary``). Every reader of a record goes through
``summary_view``, which puts the values back or reports the cell as removed; no code
reads the personal cells of ``payload_summary`` directly.
"""

import json
import math
import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    text,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.audit_registry import (
    AUDIT_REGISTRY,
    AuditActionSpec,
    AuditFieldSpec,
    AuditRegistry,
    is_forbidden_field_name,
)
from app.core.audit_summary import (
    AuditChangeView,
    AuditSlot,
    AuditSummaryError,
    AuditSummaryReason,
    AuditSummaryView,
    read_summary,
    split_personal_data,
)
from app.core.clock import Clock, utc_now
from app.core.db import Base, UtcDateTime
from app.core.envelope import current_correlation_id
from app.core.permissions import SYSTEM_ROLES

__all__ = [
    "MAX_PAYLOAD_BYTES",
    "MAX_TARGET_ID_LENGTH",
    "SYSTEM_ACTOR_ROLE",
    "AuditActor",
    "AuditChangeView",
    "AuditEntry",
    "AuditEntryError",
    "AuditEntryReason",
    "AuditEvent",
    "AuditRecorder",
    "AuditSlot",
    "AuditSummaryError",
    "AuditSummaryReason",
    "AuditSummaryView",
    "AuditValue",
    "summary_view",
]

SYSTEM_ACTOR_ROLE = "system"
"""``actor_role`` of a change no person made; ``actor_user_id`` is then ``NULL``."""

MAX_PAYLOAD_BYTES = 16384
"""The largest ``payload_summary``, measured as ``json.dumps(..., sort_keys=True)`` bytes."""

MAX_TARGET_ID_LENGTH = 64
"""The longest ``target_id``; the column is ``varchar(64)``."""

type AuditValue = str | int | float | bool | None | list[AuditValue] | dict[str, AuditValue]
"""A summary value: a JSON scalar (finite floats only), or a list or object of them."""

AuditEntryReason = Literal[
    "unregistered_action",
    "target_mismatch",
    "invalid_actor",
    "task_scope",
    "kind_mismatch",
    "unknown_field",
    "invalid_value",
    "payload_too_large",
]
"""Why ``record`` rejected an entry, in the order the rules are checked."""


_TABLE_COMMENT = (
    "Audit log of changes; rows are never deleted, and the only allowed update clears pii_values."
)
"""The ``audit_events`` table comment; the migration writes the same text."""

_PAYLOAD_SUMMARY_COMMENT = (
    "Registered fields only, shaped as changes and details; personal-data cells are"
    " null and marked under pii. Never passwords, tokens or answers."
)
"""The ``payload_summary`` column comment; the migration writes the same text."""


class AuditEvent(Base):
    """One append-only audit record of a change (``audit_events``).

    ``actor_role`` is the actor's system role at the time of the change, or ``system``
    when no person acted; the CHECK ties it to whether ``actor_user_id`` is set.
    ``payload_summary`` holds ``{"changes": ..., "details": ...}`` with registered fields
    only, never passwords, tokens or answers. A non-null value of a field registered as
    ``pii`` is not kept there: its cell is ``null``, the ``pii`` key of the summary marks
    the cell, and the value sits in ``pii_values`` (same shape, moved cells only) until it
    is cleared to SQL ``NULL``. ``pii_values`` is ``NULL`` on a record with no personal
    data. ``task_id`` has no foreign key until the ``task`` table exists.
    """

    __tablename__ = "audit_events"
    __table_args__ = (
        # The text must stay equal to the migration's literal
        # (tests/unit/test_check_constraints_match_migrations.py).
        CheckConstraint(
            "(actor_user_id IS NULL AND actor_role = 'system')"
            " OR (actor_user_id IS NOT NULL AND actor_role <> 'system')",
            name="actor_matches_role",
        ),
        Index(None, "target_type", "target_id", "occurred_at"),
        Index(None, "task_id", "occurred_at"),
        Index(None, "occurred_at"),
        # Named explicitly: the naming convention would call it ix_audit_events_occurred_at,
        # which the index above already uses.
        Index(
            "ix_audit_events_pii_pending",
            "occurred_at",
            "id",
            postgresql_where=text("pii_values IS NOT NULL"),
            sqlite_where=text("pii_values IS NOT NULL"),
        ),
        {"comment": _TABLE_COMMENT},
    )

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True,
        comment="Sequential record identifier; increases with every new row.",
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that made the change; NULL exactly when the system acted.",
    )
    actor_role: Mapped[str] = mapped_column(
        String(32),
        comment="Actor's system role when the change was made, or 'system'; never updated.",
    )
    action: Mapped[str] = mapped_column(
        String(64), comment="Registered action name, a namespaced verb such as member.deactivated."
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Task the change belongs to; NULL for events outside any task."
    )
    target_type: Mapped[str] = mapped_column(
        String(64), comment="Kind of object the change was made to, such as user."
    )
    target_id: Mapped[str] = mapped_column(
        String(64), comment="Identifier of the changed object; not a foreign key."
    )
    payload_summary: Mapped[dict[str, Any]] = mapped_column(JSON, comment=_PAYLOAD_SUMMARY_COMMENT)
    pii_values: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment=(
            "Registered personal-data values moved out of payload_summary;"
            " set to NULL once, when they are removed."
        ),
    )
    request_id: Mapped[str | None] = mapped_column(
        String(64),
        comment="Correlation ID of the API request; NULL for background and system events.",
    )
    occurred_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="Server time when the change was recorded (UTC)."
    )


@dataclass(frozen=True)
class AuditActor:
    """Who made a change: an account with its system role at that moment, or the system.

    Build it with ``user`` or ``system``. ``record`` rejects any other combination, and a
    task role (``annotator``, ``reviewer``, ``project_leader``) as ``role``; a caller that
    needs the acting task role puts it in a registered ``details`` field.

    Attributes:
        user_id: The account, or ``None`` for the system.
        role: The account's system role, or ``system``.
    """

    user_id: uuid.UUID | None
    role: str

    @classmethod
    def user(cls, user_id: uuid.UUID, role: str) -> "AuditActor":
        """Return an account actor; ``role`` comes from the ``Principal``, never the JWT."""
        return cls(user_id, role)

    @classmethod
    def system(cls) -> "AuditActor":
        """Return the actor of a change the system made by itself."""
        return cls(None, SYSTEM_ACTOR_ROLE)


@dataclass(frozen=True)
class AuditEntry:
    """One change or event a caller hands to ``AuditRecorder.record``.

    Attributes:
        action: A registered action name.
        target_type: The registered kind of the changed object.
        target_id: The object's identifier, 1 to 64 characters.
        actor: Who made the change.
        task_id: The task the change belongs to, as the action's ``task_scope`` demands.
        before: Registered fields before a ``change``; empty for an ``event``.
        after: Registered fields after a ``change``; empty for an ``event``.
        details: Registered fields that describe the change rather than a value of it.
    """

    action: str
    target_type: str
    target_id: str
    actor: AuditActor
    task_id: uuid.UUID | None = None
    before: Mapping[str, AuditValue] = field(default_factory=dict)
    after: Mapping[str, AuditValue] = field(default_factory=dict)
    details: Mapping[str, AuditValue] = field(default_factory=dict)


class AuditEntryError(ValueError):
    """An entry does not match its registration: a bug in the caller, not a user error.

    The message carries the reason, the action and the field name only, never a value,
    so it is safe to log. Callers let it propagate (``500 INTERNAL_ERROR``).

    Args:
        reason: The rule the entry broke.
        action: The entry's action name.
        field: The offending field, for ``unknown_field`` and ``invalid_value``.
    """

    def __init__(self, reason: AuditEntryReason, action: str, field: str | None = None) -> None:
        self.reason: AuditEntryReason = reason
        self.action = action
        self.field = field
        where = "" if field is None else f" field={field}"
        super().__init__(f"audit entry rejected: reason={reason} action={action}{where}")


def _valid_value(value: object, spec: AuditFieldSpec) -> bool:
    """Return whether ``value`` fits ``spec``; nested keys follow the field-name rules."""
    if value is None or isinstance(value, bool | int):
        return spec.allowed_values is None or value is None
    if isinstance(value, str):
        allowed = spec.allowed_values
        return len(value) <= spec.max_length and (allowed is None or value in allowed)
    if spec.allowed_values is not None:
        return False
    if isinstance(value, float):
        return math.isfinite(value)
    if isinstance(value, list):
        return all(_valid_value(item, spec) for item in value)
    if isinstance(value, dict):
        return all(
            isinstance(k, str) and not is_forbidden_field_name(k) and _valid_value(v, spec)
            for k, v in value.items()
        )
    return False


class AuditRecorder:
    """The single writer of ``audit_events``; stateless apart from its registry and clock.

    One instance may be shared across requests, event loops and threads.

    Args:
        registry: The action registry entries are checked against.
        clock: The source of ``occurred_at`` (backend-agent-rules B13).
    """

    def __init__(self, *, registry: AuditRegistry = AUDIT_REGISTRY, clock: Clock = utc_now) -> None:
        self._registry = registry
        self._clock = clock

    def record(self, session: AsyncSession | Session, entry: AuditEntry) -> AuditEvent | None:
        """Add one audit record for ``entry`` to the caller's ``session``.

        Synchronous and free of I/O: it checks the entry, builds the summary, moves the
        non-null values of ``pii`` fields to ``pii_values`` and calls ``session.add``;
        the caller flushes and commits with its own business change, and a failed commit
        rolls both back. ``request_id`` is read from the current request's
        correlation ID at this moment (``None`` outside a request). The caller must lock
        the row or compare a version first, or two concurrent calls may both record.

        Args:
            session: The caller's ``AsyncSession`` or worker ``Session``.
            entry: The change or event.

        Returns:
            The added ``AuditEvent`` (its ``id`` is set at flush), or ``None`` when a
            ``change`` action's values are all unchanged and nothing was added.

        Raises:
            AuditEntryError: The entry does not match its registration or a limit; nothing
                was added.
        """
        spec = self._registry.get(entry.action)
        if spec is None:
            raise AuditEntryError("unregistered_action", entry.action)
        self._validate(spec, entry)
        summary = self._summary(spec, entry)
        if summary is None:
            return None
        pii_fields = [field_spec.name for field_spec in spec.fields if field_spec.pii]
        summary, pii_values = split_personal_data(summary, pii_fields)
        event = AuditEvent(
            actor_user_id=entry.actor.user_id,
            actor_role=entry.actor.role,
            action=entry.action,
            task_id=entry.task_id,
            target_type=entry.target_type,
            target_id=entry.target_id,
            payload_summary=summary,
            pii_values=pii_values,
            request_id=current_correlation_id(),
            occurred_at=self._clock(),
        )
        session.add(event)
        return event

    @staticmethod
    def _validate(spec: AuditActionSpec, entry: AuditEntry) -> None:
        """Apply rules 2 to 7 in order; raise ``AuditEntryError`` at the first broken one."""
        action = entry.action
        if entry.target_type != spec.target_type or not (
            1 <= len(entry.target_id) <= MAX_TARGET_ID_LENGTH
        ):
            raise AuditEntryError("target_mismatch", action)
        actor = entry.actor
        if not (
            (actor.user_id is None and actor.role == SYSTEM_ACTOR_ROLE)
            or (actor.user_id is not None and actor.role in SYSTEM_ROLES)
        ):
            raise AuditEntryError("invalid_actor", action)
        if (spec.task_scope == "required" and entry.task_id is None) or (
            spec.task_scope == "forbidden" and entry.task_id is not None
        ):
            raise AuditEntryError("task_scope", action)
        has_values = bool(entry.before) or bool(entry.after)
        if has_values != (spec.kind == "change"):
            raise AuditEntryError("kind_mismatch", action)
        fields = {field.name: field for field in spec.fields}
        for values in (entry.before, entry.after, entry.details):
            for name, value in values.items():
                if name not in fields:
                    raise AuditEntryError("unknown_field", action, str(name))
                if not _valid_value(value, fields[name]):
                    raise AuditEntryError("invalid_value", action, name)

    @staticmethod
    def _summary(spec: AuditActionSpec, entry: AuditEntry) -> dict[str, Any] | None:
        """Return the checked summary as a fresh copy, or ``None`` when nothing changed.

        The size limit applies to the whole summary, personal values included.
        """
        changes: dict[str, AuditValue] = {}
        for field_spec in spec.fields:
            old, new = entry.before.get(field_spec.name), entry.after.get(field_spec.name)
            if old != new:
                changes[field_spec.name] = {"from": old, "to": new}
        if spec.kind == "change" and not changes:
            return None
        text = json.dumps({"changes": changes, "details": dict(entry.details)}, sort_keys=True)
        if len(text.encode()) > MAX_PAYLOAD_BYTES:
            raise AuditEntryError("payload_too_large", entry.action)
        summary: dict[str, Any] = json.loads(text)
        return summary


def summary_view(event: AuditEvent) -> AuditSummaryView:
    """Return ``event``'s summary with each cell's value and whether it was removed.

    The only way to read a record's summary. Pure: it reads the two loaded JSON columns,
    so it works on a detached ``AuditEvent`` too, and touches no session.

    Args:
        event: The record.

    Returns:
        The view; see ``app.core.audit_summary.read_summary``.

    Raises:
        AuditSummaryError: The ``pii`` marks and ``pii_values`` do not fit together, a
            server fault the caller lets propagate.
    """
    return read_summary(event.payload_summary, event.pii_values)
