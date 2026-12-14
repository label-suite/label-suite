"""The account write scope, in one place (backend-agent-rules B16, agent-rules R4).

Two checks read it. The account write gate check (``account_write_gate_check``) treats the
columns of the account-owned models as fields a service must not set directly
(``account_columns``). The write-order check (``write_order.assert_locked_first``) treats
their tables, plus the lock-ordered extras, as tables no statement may write before the
account's row is locked (``ACCOUNT_TABLES``). Both are derived from the models below, so
neither check keeps its own copy of the table or column names.
"""

from sqlalchemy.orm import DeclarativeBase

from app.core.audit import AuditEvent
from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordToken,
    AccountRefreshToken,
    AccountSession,
    User,
)
from app.modules.account.models.avatar_reclaims import AccountAvatarReclaimCandidate
from app.modules.account.models.deletion_requests import UserDeletionRequest

__all__ = [
    "ACCOUNT_OWNED_MODELS",
    "ACCOUNT_TABLES",
    "LOCK_ORDERED_EXTRA_MODELS",
    "account_columns",
]

ACCOUNT_OWNED_MODELS: tuple[type[DeclarativeBase], ...] = (
    User,
    AccountSession,
    AccountRefreshToken,
    AccountPasswordToken,
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountAvatarReclaimCandidate,
)
"""The account's own row and the rows it owns; only the write gate's holder may change them."""

LOCK_ORDERED_EXTRA_MODELS: tuple[type[DeclarativeBase], ...] = (
    # A deletion request is written in the same transaction as the account it deletes, so it
    # must come after the account's lock even though services may write it directly.
    UserDeletionRequest,
    # An audit event naming the account is recorded inside the action's transaction, so it
    # must also come after the account's lock.
    AuditEvent,
)
"""Tables written only after the account's lock, though they are not account-owned columns."""


def account_columns() -> frozenset[str]:
    """Return every column name of the account-owned models, from their metadata."""
    return frozenset(
        column.name for model in ACCOUNT_OWNED_MODELS for column in model.__table__.columns
    )


ACCOUNT_TABLES: frozenset[str] = frozenset(
    str(model.__tablename__) for model in (*ACCOUNT_OWNED_MODELS, *LOCK_ORDERED_EXTRA_MODELS)
)
"""The account's own row and the rows it owns, plus the audit records naming it."""
