"""ORM model of who has read a guideline version (``task_guideline_confirmation``)."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskGuidelineConfirmation"]


class TaskGuidelineConfirmation(Base):
    """The proof that an account confirmed having read a guideline version; at most one of each.

    It belongs to the account and not to a membership, so it still counts after the person was
    removed from the task and came back. The task follows from the version and is not stored.
    The application has no path that changes or deletes a row, and both foreign keys restrict
    deletion; deleting an account only makes its ``users`` row anonymous. A row is read for the
    account's own request alone, and only as one yes or no: nobody learns who else confirmed.
    """

    __tablename__ = "task_guideline_confirmation"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "guideline_version_id",
            name="uq_task_guideline_confirmation_user_id_guideline_version_id",
        ),
        {"comment": "Guideline versions an account confirmed having read; one row for each."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Confirmation identifier."
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that confirmed; only its own requests read the row.",
    )
    guideline_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        # The conventional name would be longer than the 63 characters PostgreSQL keeps.
        ForeignKey(
            "task_guideline_version.id",
            name="fk_task_guideline_confirmation_guideline_version",
            ondelete="RESTRICT",
        ),
        comment="Guideline version that was read; it also tells the task.",
    )
    confirmed_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When it was first confirmed (UTC)."
    )
