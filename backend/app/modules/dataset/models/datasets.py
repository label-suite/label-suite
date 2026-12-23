"""ORM model of a dataset (``dataset``)."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["Dataset"]


class Dataset(Base):
    """The identity that all versions of one dataset share; its content is in the versions.

    A task has one dataset, and replacing its files makes a successor version of the same
    dataset. There is no name: no page shows or asks for one.
    """

    __tablename__ = "dataset"
    __table_args__ = ({"comment": "Datasets; the content lives in their versions."},)

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Dataset identifier; never edited."
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that created the dataset; never changes.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the dataset was created (UTC)."
    )
