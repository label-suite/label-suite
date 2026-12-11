"""Avatar reclaim candidates for async profile writes and sync daily work."""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, case, delete, or_, select, update
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.postgresql.dml import Insert as PostgreSQLInsert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.dialects.sqlite.dml import Insert as SQLiteInsert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import Base
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount

__all__ = [
    "AsyncAvatarReclaimRepository",
    "AvatarReclaimCursor",
    "AvatarReclaimRepository",
    "LockedAvatar",
    "candidate_insert",
    "dialect_insert",
]


def dialect_insert(
    session: Session | AsyncSession, model: type[Base]
) -> SQLiteInsert | PostgreSQLInsert:
    """Return the bound dialect's native ``INSERT`` of ``model``, which supports ``ON CONFLICT``.

    Args:
        session: The sync or async session whose bound dialect selects the statement.
        model: The mapped class to insert into.

    Raises:
        RuntimeError: The session uses a database tier unsupported by the app.
    """
    dialect = session.get_bind().dialect.name
    if dialect == "sqlite":
        return sqlite_insert(model)
    if dialect == "postgresql":
        return postgresql_insert(model)
    raise RuntimeError("unsupported_database")


def candidate_insert(
    session: Session | AsyncSession, values: dict[str, object]
) -> SQLiteInsert | PostgreSQLInsert:
    """Return the dialect's native candidate ``INSERT`` so callers can add ``ON CONFLICT``.

    Args:
        session: The sync or async session whose bound dialect selects the statement.
        values: Column values of the one candidate row to insert.

    Returns:
        A SQLite or PostgreSQL ``Insert`` of ``AccountAvatarReclaimCandidate``.

    Raises:
        RuntimeError: The session uses a database tier unsupported by the app.
    """
    return dialect_insert(session, AccountAvatarReclaimCandidate).values(**values)


@dataclass(frozen=True)
class AvatarReclaimCursor:
    """Identify the last candidate visited in one stable reclaim run.

    Attributes:
        eligible_at: Candidate eligibility time used as the first sort key.
        user_id: Account that owns the private object.
        object_key: Complete opaque object key.
    """

    eligible_at: datetime
    user_id: uuid.UUID
    object_key: str


@dataclass(frozen=True)
class LockedAvatar:
    """The current avatar reference read while the account row is locked.

    Attributes:
        avatar_url: Stored avatar reference, or ``None`` when the account has none.
    """

    avatar_url: str | None


class AsyncAvatarReclaimRepository:
    """Write avatar reclaim candidates through an API request's async session.

    Args:
        session: The async session whose transaction is owned by ``ProfileService``.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def upsert(
        self,
        account: LockedAccount,
        object_key: str,
        detached_at: datetime,
        eligible_at: datetime,
    ) -> None:
        """Insert a candidate of the locked account or keep each timestamp's later value.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        await self.upsert_by_user_id(account.id, object_key, detached_at, eligible_at)

    async def upsert_by_user_id(
        self,
        user_id: uuid.UUID,
        object_key: str,
        detached_at: datetime,
        eligible_at: datetime,
    ) -> None:
        """Insert a candidate or atomically keep each timestamp's later value.

        Args:
            user_id: Account that owns the private avatar object.
            object_key: Complete opaque key of that object.
            detached_at: Time of the committed profile detachment.
            eligible_at: Earliest allowed reclamation time.

        Returns:
            None. The statement is staged in the caller's transaction.

        Raises:
            RuntimeError: The session uses a database tier unsupported by the app.
        """
        values: dict[str, object] = {
            "user_id": user_id,
            "object_key": object_key,
            "detached_at": detached_at,
            "eligible_at": eligible_at,
        }
        statement = candidate_insert(self._session, values)
        excluded = statement.excluded
        await self._session.execute(
            statement.on_conflict_do_update(
                index_elements=[
                    AccountAvatarReclaimCandidate.user_id,
                    AccountAvatarReclaimCandidate.object_key,
                ],
                set_={
                    "detached_at": case(
                        (
                            excluded.detached_at > AccountAvatarReclaimCandidate.detached_at,
                            excluded.detached_at,
                        ),
                        else_=AccountAvatarReclaimCandidate.detached_at,
                    ),
                    "eligible_at": case(
                        (
                            excluded.eligible_at > AccountAvatarReclaimCandidate.eligible_at,
                            excluded.eligible_at,
                        ),
                        else_=AccountAvatarReclaimCandidate.eligible_at,
                    ),
                },
            )
        )


class AvatarReclaimRepository:
    """Read and remove reclaim candidates through a worker's sync session.

    Args:
        session: The sync session whose transactions are owned by
            ``AvatarReclaimService``.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def due_batch(
        self,
        now: datetime,
        limit: int,
        after: AvatarReclaimCursor | None,
    ) -> list[AccountAvatarReclaimCandidate]:
        """Return a stable keyset page of candidates eligible by ``now``.

        Args:
            now: Inclusive eligibility bound fixed for this run.
            limit: Maximum candidates to return.
            after: Last candidate already attempted, or ``None`` for the first page.

        Returns:
            Candidates ordered by eligibility, account, then object key.
        """
        statement = select(AccountAvatarReclaimCandidate).where(
            AccountAvatarReclaimCandidate.eligible_at <= now
        )
        if after is not None:
            statement = statement.where(
                or_(
                    AccountAvatarReclaimCandidate.eligible_at > after.eligible_at,
                    and_(
                        AccountAvatarReclaimCandidate.eligible_at == after.eligible_at,
                        AccountAvatarReclaimCandidate.user_id > after.user_id,
                    ),
                    and_(
                        AccountAvatarReclaimCandidate.eligible_at == after.eligible_at,
                        AccountAvatarReclaimCandidate.user_id == after.user_id,
                        AccountAvatarReclaimCandidate.object_key > after.object_key,
                    ),
                )
            )
        statement = statement.order_by(
            AccountAvatarReclaimCandidate.eligible_at,
            AccountAvatarReclaimCandidate.user_id,
            AccountAvatarReclaimCandidate.object_key,
        ).limit(limit)
        return list(self._session.scalars(statement))

    def lock_user_and_get_avatar(self, user_id: uuid.UUID) -> LockedAvatar | None:
        """Lock an account row and freshly read its current avatar reference.

        Args:
            user_id: Candidate owner to lock.

        Returns:
            ``None`` when the account does not exist, otherwise a value object whose
            ``avatar_url`` may itself be ``None``.
        """
        locked = self._session.execute(
            update(User)
            .where(User.id == user_id)
            .values(updated_at=User.updated_at)
            .execution_options(synchronize_session=False)
        )
        if rowcount(locked) == 0:
            return None
        avatar_url = self._session.execute(
            select(User.avatar_url)
            .where(User.id == user_id)
            .execution_options(populate_existing=True)
        ).scalar_one()
        return LockedAvatar(avatar_url=avatar_url)

    def delete(self, account: LockedAccount, object_key: str) -> int:
        """Delete one exact candidate of the locked account without committing.

        Returns:
            How many rows were deleted.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return self.delete_by_user_id(account.id, object_key)

    def delete_by_user_id(self, user_id: uuid.UUID, object_key: str) -> int:
        """Delete one exact candidate without committing.

        Args:
            user_id: Candidate owner.
            object_key: Candidate's complete opaque object key.

        Returns:
            Number of deleted rows, zero or one.
        """
        result = self._session.execute(
            delete(AccountAvatarReclaimCandidate)
            .where(
                AccountAvatarReclaimCandidate.user_id == user_id,
                AccountAvatarReclaimCandidate.object_key == object_key,
            )
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)
