"""ORM model for detached account avatar objects awaiting safe reclamation."""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, ForeignKey, Uuid
from sqlalchemy.orm import Mapped, mapped_column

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
