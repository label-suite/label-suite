"""The purge conditions of the temporary account records, written once.

The purge a request does in passing (``RegistrationRequestRepository.purge_expired``,
``PasswordResetRequestRepository.purge_before``) and the daily purge
(``RetentionRepository``) both select rows with these conditions, so the two can never
disagree about which rows are due.
"""

from datetime import datetime

from sqlalchemy import ColumnElement

from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountPasswordResetRequest,
    AccountRegistrationRequest,
)

__all__ = [
    "expired_email_change_requests",
    "expired_registration_requests",
    "old_password_reset_requests",
]


def expired_registration_requests(before: datetime) -> ColumnElement[bool]:
    """Return the condition for registration requests whose link expired before ``before``.

    Strictly before: a link expiring exactly at ``before`` is not yet due.
    """
    return AccountRegistrationRequest.expires_at < before


def old_password_reset_requests(before: datetime) -> ColumnElement[bool]:
    """Return the condition for password-reset requests created at or before ``before``."""
    return AccountPasswordResetRequest.created_at <= before


def expired_email_change_requests(before: datetime) -> ColumnElement[bool]:
    """Return the condition for pending Email changes whose link expired by ``before``.

    At or before: a link expiring exactly at ``before`` can no longer be used, the same
    bound the verification applies (``expires_at > now`` is usable).
    """
    return AccountEmailChangeRequest.expires_at <= before
