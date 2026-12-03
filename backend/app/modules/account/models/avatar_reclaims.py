"""ORM models for detached account avatar objects and the orphan scan position."""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime


class AccountAvatarReclaimCandidate(Base):
    """A detached private avatar object awaiting safe reclamation.

    The composite key confines a candidate to one account and object. A later
    detachment of the same object updates both timestamps through the account
    repository without ever moving the eligibility deadline earlier.
    """

    __tablename__ = "account_avatar_reclaim_candidate"
    __table_args__ = (
        CheckConstraint("eligible_at >= detached_at", name="eligible_after_detached"),
        {"comment": "Detached private avatar objects awaiting daily reclamation."},
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        comment="Account that owns the detached private avatar object.",
    )
    object_key: Mapped[str] = mapped_column(
        CHAR(65),
        primary_key=True,
        comment="Opaque profile-avatar object key; never a filesystem path.",
    )
    detached_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the committed profile transaction detached the object (UTC).",
    )
    eligible_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        index=True,
        comment="Earliest time the daily worker may reclaim the object (UTC).",
    )


class AccountAvatarOrphanScanCursor(Base):
    """The persisted position of the daily profile-avatar orphan scan.

    One row per scan scope, fixed to ``profile-avatar``. While a cycle runs,
    ``last_completed_at`` is null and the position pair holds the last committed
    object or listing boundary (or nothing right after the cycle starts); once a cycle
    reaches the end, the pair is cleared and ``last_completed_at`` is set. Writes are
    compare-and-set updates in the account repository, so no row lock is needed.
    """

    __tablename__ = "account_avatar_orphan_scan_cursor"
    __table_args__ = (
        CheckConstraint("scope = 'profile-avatar'", name="scope_profile_avatar"),
        CheckConstraint(
            "(owner_key IS NULL AND object_key IS NULL)"
            " OR (owner_key IS NOT NULL AND object_key IS NOT NULL)",
            name="position_pair",
        ),
        CheckConstraint(
            "last_completed_at IS NULL OR last_completed_at >= cycle_started_at",
            name="completed_after_started",
        ),
        {"comment": "Persisted keyset position of the daily profile-avatar orphan scan."},
    )

    scope: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
        comment="Upload namespace the scan walks; always profile-avatar.",
    )
    owner_key: Mapped[str | None] = mapped_column(
        String(64),
        comment=(
            "Owner segment of the last committed scan position; null when the cycle"
            " has just started or has completed."
        ),
    )
    object_key: Mapped[str | None] = mapped_column(
        CHAR(65),
        comment=(
            "Object key or listing boundary of the last committed scan position;"
            " never a filesystem path."
        ),
    )
    cycle_started_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the current or most recent scan cycle started (UTC).",
    )
    last_completed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime,
        comment="When the most recent cycle reached the end (UTC); null while one runs.",
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        comment="When the scan position was last committed (UTC).",
    )
