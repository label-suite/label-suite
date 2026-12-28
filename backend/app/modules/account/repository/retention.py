"""The daily purge's data access, on the worker's sync session (design D8, D11, D12).

Every method only reads and writes; ``AccountRetentionService`` commits each batch. The
conditions compare columns with values or with each other, so SQLite and PostgreSQL agree
without date arithmetic in SQL, and a bounded delete is written ``DELETE ... WHERE id IN
(SELECT id ... ORDER BY ... LIMIT :n)`` (``user_id`` for the pending Email changes,
keyed by account) because neither database takes ``DELETE ... LIMIT``. Deleting a session
deletes its refresh tokens first, in the same transaction, without relying on
``ON DELETE CASCADE``.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, exists, or_, select, update
from sqlalchemy.orm import Session, aliased

from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountPasswordResetRequest,
    AccountRefreshToken,
    AccountRegistrationRequest,
    AccountSession,
)
from app.modules.account.repository.purge_statements import (
    expired_email_change_requests,
    expired_registration_requests,
    old_password_reset_requests,
)
from app.modules.account.repository.results import rowcount

__all__ = ["RetentionRepository"]


class RetentionRepository:
    """Selects and removes due account rows in batches; never commits.

    Args:
        session: The worker's sync session for this run.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def ended_session_batch(
        self, revoked_before: datetime, started_before: datetime, seen_before: datetime, limit: int
    ) -> list[uuid.UUID]:
        """Return up to ``limit`` IDs of ended sessions that still hold source information.

        A session is due when it was revoked at or before ``revoked_before``, started at or
        before ``started_before`` or was last seen at or before ``seen_before``. Sessions
        whose source information is already cleared are never selected again, so a rerun
        finds nothing new.
        """
        statement = (
            select(AccountSession.id)
            .where(
                AccountSession.source_info.is_not(None),
                or_(
                    AccountSession.revoked_at <= revoked_before,
                    AccountSession.started_at <= started_before,
                    AccountSession.last_seen_at <= seen_before,
                ),
            )
            .order_by(AccountSession.id)
            .limit(limit)
        )
        return list(self._session.scalars(statement))

    def delete_sessions(self, session_ids: Sequence[uuid.UUID]) -> int:
        """Delete these sessions and their refresh tokens; return how many sessions went."""
        if not session_ids:
            return 0
        self._session.execute(
            delete(AccountRefreshToken)
            .where(AccountRefreshToken.session_id.in_(session_ids))
            .execution_options(synchronize_session=False)
        )
        result = self._session.execute(
            delete(AccountSession)
            .where(AccountSession.id.in_(session_ids))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    def scrub_source_info(self, session_ids: Sequence[uuid.UUID]) -> int:
        """Clear the source information of these sessions; nothing else changes.

        Returns:
            How many sessions still had it.
        """
        if not session_ids:
            return 0
        result = self._session.execute(
            update(AccountSession)
            .where(AccountSession.id.in_(session_ids), AccountSession.source_info.is_not(None))
            .values(source_info=None)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    def delete_tokens_of_ended_sessions(
        self, started_before: datetime, seen_before: datetime, limit: int
    ) -> int:
        """Delete up to ``limit`` refresh tokens whose session has ended; return the count.

        Due are the tokens of a session that was revoked before its limit, started at or
        before ``started_before`` or was last seen at or before ``seen_before``. A session
        revoked because it had expired waits for the last two, so that another tab still
        hears "expired". Tokens of active sessions, used ones included, are never touched:
        reuse detection needs them.

        The newest token of a session expires with the session, so "revoked before its
        limit" is "some token expires after ``revoked_at``". Deleting in the order of
        ``expires_at`` keeps that token until the last, whatever the batch size.
        """
        newer = aliased(AccountRefreshToken)
        revoked_before_its_limit = exists().where(
            newer.session_id == AccountSession.id, newer.expires_at > AccountSession.revoked_at
        )
        due = (
            select(AccountRefreshToken.id)
            .join(AccountSession, AccountSession.id == AccountRefreshToken.session_id)
            .where(
                or_(
                    revoked_before_its_limit,
                    AccountSession.started_at <= started_before,
                    AccountSession.last_seen_at <= seen_before,
                )
            )
            .order_by(AccountRefreshToken.expires_at, AccountRefreshToken.id)
            .limit(limit)
        )
        result = self._session.execute(
            delete(AccountRefreshToken)
            .where(AccountRefreshToken.id.in_(due))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    def delete_registration_requests(self, before: datetime, limit: int) -> int:
        """Delete up to ``limit`` registration requests that expired before ``before``."""
        due = (
            select(AccountRegistrationRequest.id)
            .where(expired_registration_requests(before))
            .order_by(AccountRegistrationRequest.id)
            .limit(limit)
        )
        result = self._session.execute(
            delete(AccountRegistrationRequest)
            .where(AccountRegistrationRequest.id.in_(due))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    def delete_password_reset_requests(self, before: datetime, limit: int) -> int:
        """Delete up to ``limit`` password-reset requests created at or before ``before``."""
        due = (
            select(AccountPasswordResetRequest.id)
            .where(old_password_reset_requests(before))
            .order_by(AccountPasswordResetRequest.id)
            .limit(limit)
        )
        result = self._session.execute(
            delete(AccountPasswordResetRequest)
            .where(AccountPasswordResetRequest.id.in_(due))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    def delete_email_change_requests(self, before: datetime, limit: int) -> int:
        """Delete up to ``limit`` pending Email changes whose link expired by ``before``."""
        due = (
            select(AccountEmailChangeRequest.user_id)
            .where(expired_email_change_requests(before))
            .order_by(AccountEmailChangeRequest.user_id)
            .limit(limit)
        )
        result = self._session.execute(
            delete(AccountEmailChangeRequest)
            .where(AccountEmailChangeRequest.user_id.in_(due))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)
