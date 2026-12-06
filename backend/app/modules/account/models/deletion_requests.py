"""ORM model of the record of account deletion requests (``user_deletion_request``)."""

import uuid
from datetime import datetime

from sqlalchemy import Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime


class UserDeletionRequest(Base):
    """One account that was deleted, kept so a restore can delete it again.

    Written in the same transaction that anonymises the account. ``user_id`` has no
    foreign key to ``users`` on purpose: the record must outlive any backup restore that
    brings the account row back, so nothing may tie it to the row's existence.
    """

    __tablename__ = "user_deletion_request"
    __table_args__ = (
        {"comment": "Accounts that were deleted; re-applied after restoring a backup."},
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        primary_key=True,
        comment="Identifier of the deleted account; deliberately not a foreign key.",
    )
    requested_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the account was deleted (UTC)."
    )
