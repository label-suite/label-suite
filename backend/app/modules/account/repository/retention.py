"""The daily purge's data access, on the worker's sync session (design D8, D11, D12).

Every method only reads and writes; ``AccountRetentionService`` commits each batch. The
conditions compare columns with values only, so SQLite and PostgreSQL agree without date
arithmetic in SQL, and a bounded delete is written ``DELETE ... WHERE id IN (SELECT id
... ORDER BY id LIMIT :n)`` because neither database takes ``DELETE ... LIMIT``. Deleting a
session deletes its refresh tokens first, in the same transaction, without relying on
``ON DELETE CASCADE``.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from app.modules.account.models import AccountRefreshToken, AccountSession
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
