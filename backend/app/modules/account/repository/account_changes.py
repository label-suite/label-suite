"""Reads one account's change records from ``audit_events`` (spec 06-01; B1, B5).

``app.core.audit`` only writes; the module that reads its own actions queries the table
itself (``backend-modules.mdx`` §稽核紀錄). Only the six user-management actions are
read, through the ``(target_type, target_id, occurred_at)`` index, with the actor's
current name joined from ``users``.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.account.models import User

__all__ = ["ACCOUNT_CHANGE_ACTIONS", "AccountChangeRepository", "AccountChangeRow"]

ACCOUNT_CHANGE_ACTIONS: tuple[str, ...] = (
    "user.created",
    "user.updated",
    "user.role_changed",
    "user.deactivated",
    "user.activated",
    "user.setup_mail_resent",
)
"""The audit actions that make up an account's change history."""


@dataclass(frozen=True)
class AccountChangeRow:
    """One change record and its actor's current name.

    Attributes:
        event: The audit record.
        actor_name: The actor's current name, or ``None`` when the system acted.
    """

    event: AuditEvent
    actor_name: str | None


def _of(user_id: uuid.UUID) -> list[ColumnElement[bool]]:
    return [
        AuditEvent.target_type == "user",
        AuditEvent.target_id == str(user_id),
        AuditEvent.action.in_(ACCOUNT_CHANGE_ACTIONS),
    ]


class AccountChangeRepository:
    """Pages through one account's change records; never writes.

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
            select(AuditEvent, User.name)
            .outerjoin(User, User.id == AuditEvent.actor_user_id)
            .where(*_of(user_id))
            .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return [AccountChangeRow(event=row[0], actor_name=row[1]) for row in result.all()]

    async def count_for_user(self, user_id: uuid.UUID) -> int:
        """Return how many change records the account has."""
        result = await self._session.execute(
            select(func.count()).select_from(AuditEvent).where(*_of(user_id))
        )
        return int(result.scalar_one())
