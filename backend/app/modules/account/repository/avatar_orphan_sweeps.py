"""The profile-avatar orphan scan position and first-confirmation candidates.

Used by the worker's sync session only. Every cursor write is a conditional ``UPDATE``
(or an insert that does nothing on conflict) whose affected-row count tells the caller
whether its expected previous state still held; nothing here commits.
"""

import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, and_, select, update
from sqlalchemy.orm import Session

from app.core.upload_listing import UploadListCursor
from app.modules.account.models.avatar_reclaims import AccountAvatarOrphanScanCursor
from app.modules.account.repository.avatar_reclaims import candidate_insert, dialect_insert
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount

__all__ = ["AVATAR_SCAN_SCOPE", "AvatarOrphanSweepRepository"]

AVATAR_SCAN_SCOPE = "profile-avatar"

_Cursor = AccountAvatarOrphanScanCursor


def _at(previous: UploadListCursor | None) -> ColumnElement[bool]:
    """Match the running cycle whose stored position equals ``previous``."""
    if previous is None:
        position = and_(_Cursor.owner_key.is_(None), _Cursor.object_key.is_(None))
    else:
        position = and_(
            _Cursor.owner_key == previous.owner_key, _Cursor.object_key == previous.object_key
        )
    return and_(_Cursor.scope == AVATAR_SCAN_SCOPE, _Cursor.last_completed_at.is_(None), position)


class AvatarOrphanSweepRepository:
    """Read and compare-and-set the single scan cursor row, and insert candidates.

    Args:
        session: The worker sync session whose transactions are owned by
            ``AvatarOrphanSweepService``.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def load_cursor(self) -> AccountAvatarOrphanScanCursor | None:
        """Return the freshly read cursor row, or ``None`` before the first cycle."""
        return self._session.scalars(
            select(_Cursor)
            .where(_Cursor.scope == AVATAR_SCAN_SCOPE)
            .execution_options(populate_existing=True)
        ).one_or_none()

    def start_cycle(self, completed_at: datetime | None, now: datetime) -> bool:
        """Start a cycle when none exists or the completed cycle that was read still holds.

        Args:
            completed_at: ``last_completed_at`` of the row the caller read, or ``None``
                when it read no row.
            now: Start time of the new cycle.

        Returns:
            ``True`` when this call created or restarted the cycle; ``False`` when a row
            already exists, a cycle is running, or another run restarted or completed a
            different cycle since the caller read it.
        """
        if completed_at is None:
            statement = (
                dialect_insert(self._session, _Cursor)
                .values(scope=AVATAR_SCAN_SCOPE, cycle_started_at=now, updated_at=now)
                .on_conflict_do_nothing(index_elements=[_Cursor.scope])
            )
            return rowcount(self._session.execute(statement)) == 1
        restarted = self._session.execute(
            update(_Cursor)
            .where(_Cursor.scope == AVATAR_SCAN_SCOPE, _Cursor.last_completed_at == completed_at)
            .values(
                owner_key=None,
                object_key=None,
                cycle_started_at=now,
                last_completed_at=None,
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        return rowcount(restarted) == 1

    def advance_cursor(
        self, previous: UploadListCursor | None, current: UploadListCursor, now: datetime
    ) -> bool:
        """Move the running cycle's position from ``previous`` to ``current``.

        Returns:
            ``True`` when exactly the expected row moved; ``False`` when another run
            already moved, completed or restarted the cycle.
        """
        moved = self._session.execute(
            update(_Cursor)
            .where(_at(previous))
            .values(owner_key=current.owner_key, object_key=current.object_key, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return rowcount(moved) == 1

    def complete_cycle(self, previous: UploadListCursor | None, now: datetime) -> bool:
        """Record that the running cycle reached the end at ``previous``.

        Returns:
            ``True`` when this call completed the cycle; ``False`` when the position or
            cycle no longer matched.
        """
        completed = self._session.execute(
            update(_Cursor)
            .where(_at(previous))
            .values(owner_key=None, object_key=None, last_completed_at=now, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return rowcount(completed) == 1

    def insert_candidate_if_absent(
        self,
        account: LockedAccount,
        object_key: str,
        confirmed_at: datetime,
        eligible_at: datetime,
    ) -> None:
        """Record a first confirmation for the locked account unless one already exists.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        self.insert_candidate_if_absent_by_user_id(
            account.id, object_key, confirmed_at, eligible_at
        )

    def insert_candidate_if_absent_by_user_id(
        self, user_id: uuid.UUID, object_key: str, confirmed_at: datetime, eligible_at: datetime
    ) -> None:
        """Record a first confirmation unless the object already has a candidate.

        An existing candidate keeps both of its times. ``IntegrityError`` from a missing
        account propagates to the caller.
        """
        statement = candidate_insert(
            self._session,
            {
                "user_id": user_id,
                "object_key": object_key,
                "detached_at": confirmed_at,
                "eligible_at": eligible_at,
            },
        )
        self._session.execute(statement.on_conflict_do_nothing())
