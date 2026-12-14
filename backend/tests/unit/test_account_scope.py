"""The account write scope has one source (account-write-gate "帳號寫入範圍只有一份來源").

The gate check's account columns and the write-order check's account tables both come from
``tests.support.account_scope``. The expected models and table names are spelled out here so
moving the scope into one place neither widens nor narrows either check.
"""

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
from tests.support import account_scope, account_write_gate_parse, write_order

SEVEN_ACCOUNT_MODELS = (
    User,
    AccountSession,
    AccountRefreshToken,
    AccountPasswordToken,
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountAvatarReclaimCandidate,
)

NINE_ACCOUNT_TABLES = frozenset(
    {
        "users",
        "account_session",
        "account_refresh_token",
        "account_password_token",
        "account_email_change_request",
        "account_notification_preference",
        "account_avatar_reclaim_candidate",
        "user_deletion_request",
        "audit_events",
    }
)


def test_the_account_owned_models_are_the_seven_account_models() -> None:
    assert set(account_scope.ACCOUNT_OWNED_MODELS) == set(SEVEN_ACCOUNT_MODELS)
    assert len(account_scope.ACCOUNT_OWNED_MODELS) == len(SEVEN_ACCOUNT_MODELS)


def test_the_lock_ordered_extras_are_deletion_requests_and_audit_events() -> None:
    assert set(account_scope.LOCK_ORDERED_EXTRA_MODELS) == {UserDeletionRequest, AuditEvent}
    assert len(account_scope.LOCK_ORDERED_EXTRA_MODELS) == 2


def test_the_account_tables_are_the_nine_tables() -> None:
    assert account_scope.ACCOUNT_TABLES == NINE_ACCOUNT_TABLES


def test_the_account_columns_are_every_column_of_the_seven_models() -> None:
    expected = frozenset(
        column.name for model in SEVEN_ACCOUNT_MODELS for column in model.__table__.columns
    )

    assert account_scope.account_columns() == expected


def test_both_checks_use_the_one_source() -> None:
    assert account_write_gate_parse.account_columns is account_scope.account_columns
    assert write_order.ACCOUNT_TABLES is account_scope.ACCOUNT_TABLES
