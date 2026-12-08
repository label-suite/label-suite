"""The role permission matrix's change history (spec 06-02 §操作紀錄抽屜; design D7, D9).

``RoleMatrixLogService`` reads one page of ``role_permission.updated`` records and names
each actor by asking the account module, the owner of ``users``, through its public
``actor_names``. This is the admin module's only import of another business module; the
independence contract lets exactly this one through (ADR-003 D12, #729). A record holds
no personal data, so the daily purge leaves it as it is, and the actor's name is always
the current one.
"""

from collections.abc import Mapping
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.core.audit import AuditEvent, summary_view
from app.core.db import get_db
from app.core.schemas import PaginatedResponse
from app.modules.admin.repository import RoleMatrixChangeRepository
from app.modules.admin.schemas import (
    RoleMatrixActorData,
    RoleMatrixCellChangeData,
    RoleMatrixChangeData,
)

__all__ = ["RoleMatrixLogService", "get_role_matrix_log_service"]


def _actor(
    event: AuditEvent, names: Mapping[UUID, account_service.ActorName]
) -> RoleMatrixActorData | None:
    found = names.get(event.actor_user_id) if event.actor_user_id is not None else None
    if found is None:
        return None
    return RoleMatrixActorData(name=found.name, deleted_code=found.deleted_code)


def _change(
    event: AuditEvent, names: Mapping[UUID, account_service.ActorName]
) -> RoleMatrixChangeData:
    view = summary_view(event)
    version = view.changes["version"]
    cells: list[dict[str, Any]] = view.details["cells"].value
    return RoleMatrixChangeData(
        id=str(event.id),
        occurred_at=event.occurred_at,
        action="permissionUpdated",
        actor=_actor(event, names),
        version_before=version.before.value,
        version_after=version.after.value,
        cells=[
            RoleMatrixCellChangeData(
                role_key=cell["role"],
                permission_key=cell["key"],
                before=cell["before"],
                after=cell["after"],
            )
            for cell in cells
        ],
    )


class RoleMatrixLogService:
    """Reads the matrix's change history; only reads, never commits.

    Args:
        db: The request's session; the actor names are read with it too.
        changes: The history repository; one over ``db`` when ``None``.
    """

    def __init__(
        self, db: AsyncSession, *, changes: RoleMatrixChangeRepository | None = None
    ) -> None:
        self._db = db
        self._changes = changes or RoleMatrixChangeRepository(db)

    async def list_changes(
        self, limit: int, offset: int
    ) -> PaginatedResponse[RoleMatrixChangeData]:
        """Return one page of the history, newest first.

        Args:
            limit: Page size, 1 to 100.
            offset: Records to skip; past the end gives an empty page.

        Returns:
            The page with each record's actor, versions and changed cells.

        Raises:
            AuditSummaryError: A record's summary is corrupt (a server fault).
            ValueError: An actor is anonymised without a deletion code (a server fault).
        """
        total = await self._changes.count()
        events = await self._changes.page(limit, offset)
        actor_ids = {e.actor_user_id for e in events if e.actor_user_id is not None}
        names = await account_service.actor_names(self._db, actor_ids)
        return PaginatedResponse(
            items=[_change(event, names) for event in events],
            total=total,
            limit=limit,
            offset=offset,
        )


def get_role_matrix_log_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleMatrixLogService:
    """FastAPI dependency: a ``RoleMatrixLogService`` over the request's session."""
    return RoleMatrixLogService(db)
