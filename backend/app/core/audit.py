"""The shared audit log (ADR-008 D6, data-table-dictionary §三 ``audit_events``).

``AuditEvent`` maps ``audit_events``, one table for every module's audited changes. It
lives in ``app.core`` because the core may not import business modules (ADR-003 D13), so
the foreign key to ``users.id`` is declared by name and the account models are never
imported. ``alembic/env.py`` imports this module explicitly, since its model discovery
only walks ``app.modules``.

Rows are append-only: the migration installs database triggers on SQLite and PostgreSQL
that reject every ``UPDATE`` and ``DELETE`` (and ``TRUNCATE`` on PostgreSQL), so neither
the ORM nor raw SQL can change or remove a row once it is written. A correction is a new
row.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["AuditEvent"]


class AuditEvent(Base):
    """One append-only audit record of a change (``audit_events``).

    ``actor_role`` is the actor's system role at the time of the change, or ``system``
    when no person acted; the CHECK ties it to whether ``actor_user_id`` is set.
    ``payload_summary`` holds ``{"changes": ..., "details": ...}`` with registered fields
    only, never passwords, tokens or answers. ``task_id`` has no foreign key until the
    ``task`` table exists.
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
        {"comment": "Append-only audit log of changes; rows are never updated or deleted."},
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
    payload_summary: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        comment=(
            "Registered fields only, shaped as changes and details; never passwords,"
            " tokens or answers."
        ),
    )
    request_id: Mapped[str | None] = mapped_column(
        String(64),
        comment="Correlation ID of the API request; NULL for background and system events.",
    )
    occurred_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="Server time when the change was recorded (UTC)."
    )
