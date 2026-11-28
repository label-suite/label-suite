"""ORM models of the ``account`` table group (data-table-dictionary §二).

Six tables land here: ``users``, ``account_session``, ``account_refresh_token``,
``account_registration_request``, ``account_password_token`` and
``account_password_reset_request``. Columns, nullability and constraints follow the
dictionary; constraint names come from ``NAMING_CONVENTION`` so SQLite and
PostgreSQL carry the same names.

Accounts are never deleted (PRD: only deactivation and reactivation), so there is
no soft-delete column and ``account_session.user_id`` restricts deletion. No row is
written by a migration: the first account comes from the Seeder initialisation
command (capability ``user-management``).
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.account.schemas import PASSWORD_LINK_PURPOSES

__all__ = [
    "SYSTEM_ROLES",
    "AccountPasswordResetRequest",
    "AccountPasswordToken",
    "AccountRefreshToken",
    "AccountRegistrationRequest",
    "AccountSession",
    "User",
]

SYSTEM_ROLES: tuple[str, ...] = ("user", "super_admin")
"""Allowed values of ``users.role``: platform member and system admin (spec 01-05).

The ``ck_users_role_allowed`` constraint lists the same values; changing one
without the other needs a new migration.
"""


def _utc_now() -> datetime:
    return datetime.now(UTC)


class User(Base):
    """A platform account that can sign in (``users``).

    Accounts have no delete path: they are deactivated, or anonymised in place on a
    deletion request (ADR-008 D7). ``hashed_password``, ``google_subject`` and
    ``credential_version`` are read only by the authentication flow and never
    returned in any response.
    """

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("length(name) BETWEEN 1 AND 100", name="name_length"),
        CheckConstraint("length(contact_info) <= 255", name="contact_info_length"),
        CheckConstraint(
            "role IN (" + ", ".join(f"'{role}'" for role in SYSTEM_ROLES) + ")",
            name="role_allowed",
        ),
        CheckConstraint("credential_version >= 0", name="credential_version_non_negative"),
        Index(
            None,
            "is_seeder",
            unique=True,
            postgresql_where=text("is_seeder"),
            sqlite_where=text("is_seeder"),
        ),
        {"comment": "Platform accounts; never deleted, only deactivated or anonymised."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Internal account identifier."
    )
    email: Mapped[str] = mapped_column(
        String(254),
        unique=True,
        comment="Sign-in and mail address, stored already normalised (NFKC + casefold).",
    )
    name: Mapped[str] = mapped_column(
        String(100), comment="Display name, 1 to 100 characters; may repeat across accounts."
    )
    contact_info: Mapped[str] = mapped_column(
        String(255),
        server_default="",
        default="",
        comment="Contact details the user entered; empty string when left blank.",
    )
    avatar_url: Mapped[str | None] = mapped_column(
        Text, comment="Location of the uploaded avatar; NULL shows the default avatar."
    )
    hashed_password: Mapped[str | None] = mapped_column(
        String, comment="Password hash; NULL means no local password (Google sign-in only)."
    )
    role: Mapped[str] = mapped_column(
        String, comment="Platform-level role: 'user' or 'super_admin'."
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, comment="Whether the account may sign in; deactivation ends every session."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=_utc_now, comment="When the account was created (UTC); immutable."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=_utc_now,
        onupdate=_utc_now,
        comment="When the account was last changed (UTC).",
    )
    anonymized_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the account was anonymised (UTC); NULL if never."
    )
    google_subject: Mapped[str | None] = mapped_column(
        String(255),
        unique=True,
        comment="OIDC 'sub' of the linked Google account; NULL when none is linked.",
    )
    credential_version: Mapped[int] = mapped_column(
        Integer,
        server_default=text("0"),
        default=0,
        comment="Credential version carried by access tokens; only ever increases.",
    )
    is_seeder: Mapped[bool] = mapped_column(
        Boolean,
        server_default=false(),
        default=False,
        comment="Whether this is the Seeder admin; at most one row is true.",
    )


class AccountSession(Base):
    """One login session of an account (``account_session``).

    ``revoked_at`` records the end for any reason; ``logged_out_at`` only an
    explicit, verifiable logout and is never later than ``revoked_at``.
    """

    __tablename__ = "account_session"
    __table_args__ = (
        UniqueConstraint("user_id", "id", name="uq_account_session_user_id_id"),
        CheckConstraint(
            "logged_out_at IS NULL OR (revoked_at IS NOT NULL AND logged_out_at <= revoked_at)",
            name="logged_out_within_revocation",
        ),
        {"comment": "Login sessions; one row per sign-in, written only by the system."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Login session identifier."
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        comment="Account this session belongs to.",
    )
    started_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the session started (UTC); the absolute limit counts from here.",
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the session was last used (UTC); the idle limit counts from here.",
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the session ended for any reason (UTC); NULL while active."
    )
    logged_out_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the user explicitly logged out (UTC); NULL otherwise."
    )
    source_info: Mapped[str | None] = mapped_column(
        Text, comment="Source address and device of the sign-in; personal data, purged later."
    )


class AccountRefreshToken(Base):
    """One refresh token of a login session (``account_refresh_token``).

    The owning session is the token family. Only the SHA-256 hash of the token is
    stored, never the raw value.
    """

    __tablename__ = "account_refresh_token"
    __table_args__ = (
        CheckConstraint("reissue_count BETWEEN 0 AND 1", name="reissue_count_range"),
        {"comment": "Refresh tokens of login sessions; readable by no user."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Refresh token identifier."
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("account_session.id", ondelete="CASCADE"),
        index=True,
        comment="Login session (token family) this token belongs to.",
    )
    token_hash: Mapped[str] = mapped_column(
        CHAR(64), unique=True, comment="Hex SHA-256 of the token; the raw token is never stored."
    )
    issued_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the token was issued (UTC)."
    )
    expires_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the token expires (UTC); never past the session's absolute limit.",
    )
    consumed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the token was first used to refresh (UTC); NULL if unused."
    )
    reissue_count: Mapped[int] = mapped_column(
        SmallInteger,
        server_default=text("0"),
        default=0,
        comment="Extra tokens reissued within the grace period; 0 or 1.",
    )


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
        default=_utc_now,
        comment="When the request was submitted (UTC); submissions are counted by this.",
    )


class AccountPasswordToken(Base):
    """One one-time password link, for a reset or an invitation (``account_password_token``).

    Only the SHA-256 hash of the link token is stored, never the raw value. Whether a
    link is usable is derived from ``expires_at``, ``used_at`` and ``invalidated_at``,
    plus the owning account being active and not anonymised (checked in the service).
    The partial unique index keeps at most one open link per account, whatever its
    purpose. The allowed purposes come from ``PASSWORD_LINK_PURPOSES``.
    """

    __tablename__ = "account_password_token"
    __table_args__ = (
        CheckConstraint(
            "purpose IN (" + ", ".join(f"'{purpose}'" for purpose in PASSWORD_LINK_PURPOSES) + ")",
            name="purpose_allowed",
        ),
        Index(
            "ix_account_password_token_user_id_open",
            "user_id",
            unique=True,
            postgresql_where=text("used_at IS NULL AND invalidated_at IS NULL"),
            sqlite_where=text("used_at IS NULL AND invalidated_at IS NULL"),
        ),
        {"comment": "One-time password reset and invitation links; readable by no user."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Password link identifier."
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        comment="Account whose password this link sets.",
    )
    purpose: Mapped[str] = mapped_column(
        String, comment="What the link is for: 'reset' or 'invite'; decides its lifetime."
    )
    token_hash: Mapped[str] = mapped_column(
        CHAR(64),
        unique=True,
        comment="Hex SHA-256 of the link token; the raw token is never stored.",
    )
    expires_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the link expires (UTC); 30 minutes for reset, 24 hours for invite.",
    )
    used_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the link was used to set a password (UTC); NULL if unused."
    )
    invalidated_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the link was invalidated (UTC); NULL if not invalidated."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=_utc_now, comment="When the link was issued (UTC)."
    )


class AccountPasswordResetRequest(Base):
    """One accepted password-reset request (``account_password_reset_request``).

    Rows exist only to count requests per normalised Email within the hourly window,
    including Emails that have no account, so the table has no foreign key and nothing
    refers to it. Rows older than the window are deleted.
    """

    __tablename__ = "account_password_reset_request"
    __table_args__ = (
        Index("ix_account_password_reset_request_email_created_at", "email", "created_at"),
        {"comment": "Accepted password-reset requests, kept only to count them per hour."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Reset request identifier."
    )
    email: Mapped[str] = mapped_column(
        String(254), comment="Requested mail address, stored already normalised (NFKC + casefold)."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=_utc_now,
        comment="When the request was accepted (UTC); requests are counted by this.",
    )
