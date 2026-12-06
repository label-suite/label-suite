"""ORM model of pending self-registration requests (``account_registration_request``).

The table has no relation to ``users``; the package ``__init__`` re-exports the model so
``from app.modules.account.models import AccountRegistrationRequest`` keeps working.
"""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, Index, String, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime


class AccountRegistrationRequest(Base):
    """One self-registration submission awaiting its link (``account_registration_request``).

    The account does not exist yet: it is created in ``users`` only when the link is
    used, by copying ``email``, ``name`` and ``hashed_password``, so the table has no
    foreign key and nothing refers to it. Only hashes of the password and of the link
    token are stored. Whether a link is usable is derived from ``expires_at``,
    ``used_at`` and ``invalidated_at``; the partial unique index keeps at most one open
    request per Email. Rows are deleted once expired past the retention period.
    """

    __tablename__ = "account_registration_request"
    __table_args__ = (
        CheckConstraint("length(name) BETWEEN 1 AND 100", name="name_length"),
        Index("ix_account_registration_request_email_created_at", "email", "created_at"),
        Index(
            "ix_account_registration_request_email_open",
            "email",
            unique=True,
            postgresql_where=text("used_at IS NULL AND invalidated_at IS NULL"),
            sqlite_where=text("used_at IS NULL AND invalidated_at IS NULL"),
        ),
        {"comment": "Pending self-registration requests; readable by no user, purged on expiry."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Registration request identifier."
    )
    email: Mapped[str] = mapped_column(
        String(254), comment="Submitted mail address, stored already normalised (NFKC + casefold)."
    )
    name: Mapped[str] = mapped_column(
        String(100), comment="Submitted display name, 1 to 100 characters after trimming."
    )
    hashed_password: Mapped[str] = mapped_column(
        String, comment="Hash of the submitted password; the raw password is never stored."
    )
    token_hash: Mapped[str] = mapped_column(
        CHAR(64),
        unique=True,
        comment="Hex SHA-256 of the link token; the raw token is never stored.",
    )
    expires_at: Mapped[datetime] = mapped_column(
        UtcDateTime, index=True, comment="When the link expires (UTC); expired rows are purged."
    )
    used_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime,
        comment="When the link was used and the account created (UTC); NULL if unused.",
    )
    invalidated_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the link was invalidated (UTC); NULL if not invalidated."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        comment="When the request was submitted (UTC); submissions are counted by this.",
    )
