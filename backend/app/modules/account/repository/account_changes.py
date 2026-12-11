"""Reads one account's change records from ``audit_events`` (spec 06-01; B1, B5).

``app.core.audit`` only writes; the module that reads its own actions queries the table
itself (``backend-modules.mdx`` §稽核紀錄). Only the seven user-management actions are
read, through the ``(target_type, target_id, occurred_at)`` index, with the actor's
current name and deletion code joined from ``users``. When an account is deleted,
``clear_personal_data_of`` clears the personal data of every record about it through
``core.audit_retention``, the only builder of the one update the table allows.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.audit_retention import MAX_BATCH_SIZE, clear_personal_data, personal_data_of_target
from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount

__all__ = ["ACCOUNT_CHANGE_ACTIONS", "AccountChangeRepository", "AccountChangeRow"]

ACCOUNT_CHANGE_ACTIONS: tuple[str, ...] = (
    "user.created",
    "user.updated",
    "user.role_changed",
    "user.deactivated",
    "user.activated",
    "user.setup_mail_resent",
    "user.deleted",
)
"""The audit actions that make up an account's change history."""


@dataclass(frozen=True)
class AccountChangeRow:
    """One change record and its actor's current name and deletion code.

    Attributes:
        event: The audit record.
        actor_name: The actor's current name as stored, or ``None`` when the system acted.
        actor_deleted_code: The actor's deletion code, or ``None`` unless the actor was
            deleted.
    """

    event: AuditEvent
    actor_name: str | None
    actor_deleted_code: str | None


def _of(user_id: uuid.UUID) -> list[ColumnElement[bool]]:
    return [
        AuditEvent.target_type == "user",
        AuditEvent.target_id == str(user_id),
        AuditEvent.action.in_(ACCOUNT_CHANGE_ACTIONS),
    ]


class AccountChangeRepository:
    """Pages through one account's change records and clears their personal data.

    Never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page_for_user(
        self, user_id: uuid.UUID, limit: int, offset: int
    ) -> list[AccountChangeRow]:
        """Return one page of the account's records, newest first, ``id`` descending on a tie."""
        result = await self._session.execute(
            select(AuditEvent, User.name, User.anonymized_code)
            .outerjoin(User, User.id == AuditEvent.actor_user_id)
            .where(*_of(user_id))
            .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return [
            AccountChangeRow(event=row[0], actor_name=row[1], actor_deleted_code=row[2])
            for row in result.all()
        ]

    async def count_for_user(self, user_id: uuid.UUID) -> int:
        """Return how many change records the account has."""
        result = await self._session.execute(
            select(func.count()).select_from(AuditEvent).where(*_of(user_id))
        )
        return int(result.scalar_one())

    async def clear_personal_data_of(self, account: LockedAccount) -> int:
        """Clear the personal data of every audit record about the locked account.

        Returns:
            How many records were cleared.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.clear_personal_data_of_by_user_id(account.id)

    async def clear_personal_data_of_by_user_id(self, user_id: uuid.UUID) -> int:
        """Clear the personal data of every audit record about the account.

        Any record whose target is this account, whatever its age or action, is cleared
        in batches of at most ``MAX_BATCH_SIZE`` until none is left; records already
        cleared are skipped, so running it again clears nothing.

        Returns:
            How many records were cleared.

        Raises:
            IntegrityError: The database refused a clearing (a broken trigger).
        """
        cleared = 0
        while ids := list(
            await self._session.scalars(
                personal_data_of_target("user", str(user_id), MAX_BATCH_SIZE)
            )
        ):
            cleared += rowcount(await self._session.execute(clear_personal_data(ids)))
        return cleared
