"""Reading accounts for user management (spec 06-01; system-design §元件清單).

``UserDirectoryService`` only reads and never commits: the account list, one account
and one account's change history. A change record shows only the registered fields of
its summary (``is_active`` as ``status``), never its request ID, actor role or details.
``managed_user_data`` is the one place an account becomes a ``ManagedUserData``, and
``password_setup_pending`` the one rule for "still waiting for a set-password link"
(design D3, clarification Q2): no local password and no Google link. The two write
services build their responses with the same function, so every response derives the
flags the same way.
"""

import uuid
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import summary_view
from app.core.auth import SystemRole
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.account.models import User
from app.modules.account.repository import (
    AccountChangeRepository,
    AccountChangeRow,
    ManagedUserRepository,
    UserFilters,
)
from app.modules.account.schemas import (
    AccountChangeAction,
    AccountChangeActorData,
    AccountChangeData,
    AccountChangeField,
    AccountChangeFieldData,
    AccountStatus,
    ManagedUserData,
)

__all__ = [
    "UserDirectoryService",
    "account_change_data",
    "get_user_directory_service",
    "managed_user_data",
    "password_setup_pending",
]


def _role(stored: str) -> SystemRole:
    """Return ``stored`` as a ``SystemRole``; the ``role_allowed`` CHECK keeps it one."""
    if stored == "super_admin":
        return "super_admin"
    if stored == "user":
        return "user"
    raise ValueError("users.role holds a value that is not a system role")


def password_setup_pending(user: User) -> bool:
    """Return whether the account has neither a local password nor a Google link."""
    return user.hashed_password is None and user.google_subject is None


def managed_user_data(user: User, *, mail_configured: bool) -> ManagedUserData:
    """Return the nine fields a system administrator sees of ``user``.

    Args:
        user: The account.
        mail_configured: Whether this deployment has a mail service.

    Raises:
        ValueError: The stored role is not a system role (the database forbids it).
    """
    pending = password_setup_pending(user)
    return ManagedUserData(
        id=user.id,
        name=user.name,
        email=user.email,
        role=_role(user.role),
        status="active" if user.is_active else "inactive",
        created_at=user.created_at,
        is_seeder=user.is_seeder,
        password_setup_pending=pending,
        setup_mail_unsent=pending and user.is_active and not mail_configured,
    )


_ACTIONS: dict[str, AccountChangeAction] = {
    "user.created": "created",
    "user.updated": "updated",
    "user.role_changed": "roleChanged",
    "user.deactivated": "deactivated",
    "user.activated": "activated",
    "user.setup_mail_resent": "setupMailResent",
}
"""Each recorded action and the name the API gives it."""

_FIELDS: dict[str, AccountChangeField] = {
    "name": "name",
    "email": "email",
    "role": "role",
    "is_active": "status",
}
"""Each summary field a change may show, in display order, and its API name."""


def _shown(field: str, value: object) -> str | None:
    if value is None:
        return None
    if field == "is_active":
        return "active" if value else "inactive"
    return str(value)


def account_change_data(row: AccountChangeRow) -> AccountChangeData:
    """Return the API shape of one change record: the five allowed keys only.

    The values are read through ``summary_view``, so a personal value comes from
    ``pii_values``; a cleared one is ``None`` with its ``removed`` flag set.

    Raises:
        AuditSummaryError: The record's personal-data marks are corrupt (server fault).
    """
    event = row.event
    summary = summary_view(event).changes
    changes = [
        AccountChangeFieldData(
            field=api_name,
            before=_shown(name, change.before.value),
            after=_shown(name, change.after.value),
            before_removed=change.before.removed,
            after_removed=change.after.removed,
        )
        for name, api_name in _FIELDS.items()
        if (change := summary.get(name)) is not None
    ]
    actor = (
        None
        if event.actor_user_id is None or row.actor_name is None
        else AccountChangeActorData(id=event.actor_user_id, name=row.actor_name)
    )
    return AccountChangeData(
        id=str(event.id),
        occurred_at=event.occurred_at,
        action=_ACTIONS[event.action],
        actor=actor,
        changes=changes,
    )


class UserDirectoryService:
    """Reads accounts for system administrators; never writes or commits.

    Args:
        db: The request's session.
        mail_configured: Whether this deployment has a mail service.
        users: Lists and reads accounts; built over ``db`` when omitted.
        changes: Pages through change records; built over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        mail_configured: bool,
        users: ManagedUserRepository | None = None,
        changes: AccountChangeRepository | None = None,
    ) -> None:
        self._db = db
        self._mail_configured = mail_configured
        self._users = users or ManagedUserRepository(db)
        self._changes = changes or AccountChangeRepository(db)

    async def list_users(
        self,
        *,
        keyword: str | None,
        role: str | None,
        status: AccountStatus | None,
        limit: int,
        offset: int,
    ) -> PaginatedResponse[ManagedUserData]:
        """Return one page of accounts that were never anonymised, newest first.

        Args:
            keyword: Part of the name or the Email, trimmed; ``None`` or empty for any.
            role: The system role to keep, or ``None`` for both.
            status: The status to keep, or ``None`` for both.
            limit: The page size, 1 to 100.
            offset: How many matches to skip.

        Returns:
            The page; ``items`` is empty when ``offset`` is not below the total.
        """
        active = None if status is None else status == "active"
        filters = UserFilters(keyword=keyword or None, role=role, active=active)
        total = await self._users.count(filters)
        rows = await self._users.search(filters, limit, offset)
        items = [managed_user_data(row, mail_configured=self._mail_configured) for row in rows]
        return PaginatedResponse[ManagedUserData](
            items=items, total=total, limit=limit, offset=offset
        )

    async def get_user(self, user_id: uuid.UUID) -> ManagedUserData:
        """Return one account.

        Raises:
            NotFoundError: No such account, or it was anonymised.
        """
        user = await self._users.get(user_id)
        if user is None:
            raise NotFoundError
        return managed_user_data(user, mail_configured=self._mail_configured)

    async def list_changes(
        self, user_id: uuid.UUID, limit: int, offset: int
    ) -> PaginatedResponse[AccountChangeData]:
        """Return one page of the account's change records, newest first.

        Raises:
            NotFoundError: No such account, or it was anonymised.
        """
        if await self._users.get(user_id) is None:
            raise NotFoundError
        total = await self._changes.count_for_user(user_id)
        rows = await self._changes.page_for_user(user_id, limit, offset)
        return PaginatedResponse[AccountChangeData](
            items=[account_change_data(row) for row in rows],
            total=total,
            limit=limit,
            offset=offset,
        )


def get_user_directory_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> UserDirectoryService:
    """FastAPI dependency: a ``UserDirectoryService`` over the request's session.

    Whether mail is configured comes from ``app.state.settings``; the service itself
    never reads ``app.state``.
    """
    settings: Settings = request.app.state.settings
    return UserDirectoryService(db, mail_configured=settings.mail_configured())
