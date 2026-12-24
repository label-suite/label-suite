"""Reading the task list (spec 03-01; task-list design 決策 1, 3; system-design §元件清單).

``TaskListService`` only reads and never commits. The scope comes from the caller alone: a
platform member sees the open tasks they hold an effective role in, a system administrator
every open task. Each row's two booleans describe only the caller: ``can_delete`` is "a
draft, and the caller is a system administrator or an effective project leader" and reads
no matrix cell (clarification D3), and is read with the task because it is part of the order;
``can_view_detail`` is the task-layer ``task.detail.view`` decision. The list is read with one
statement, and a page costs one read of the caller's roles in its tasks and one matrix read,
however many rows it has. A failed read is a server fault and is passed on, never turned into
``False``.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, SystemRole
from app.core.authz import Authorizer, TaskCells, get_authorizer
from app.core.db import get_db
from app.core.permissions import PermissionKey, TaskRole
from app.core.schemas import PaginatedResponse
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    TaskFilters,
    TaskKeyword,
    TaskRepository,
    TaskRow,
    TaskScope,
)
from app.modules.task.schemas import (
    TaskListAccessData,
    TaskListItem,
    TaskListQuery,
    TaskOutputTypeCatalogData,
)
from app.modules.task.service.listing_order import TASK_LIST_ORDER
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.search import build_keyword_match
from app.modules.task.statuses import as_task_status, stage_of, statuses_in_stage

__all__ = ["TaskListService", "get_task_list_service"]


def _filters(query: TaskListQuery, locale: str, catalog: OutputTypeCatalog) -> TaskFilters:
    match = build_keyword_match(query.keyword, locale, catalog)
    keyword = (
        None
        if match is None
        else TaskKeyword(
            pattern=match.pattern,
            statuses=frozenset(match.statuses),
            output_types=match.output_types,
        )
    )
    statuses: frozenset[str] | None = None
    if query.annotation_stage is not None:
        statuses = frozenset(statuses_in_stage(query.annotation_stage))
    if query.status is not None:
        wanted = frozenset({query.status})
        statuses = wanted if statuses is None else statuses & wanted
    return TaskFilters(keyword=keyword, output_type=query.output_type, statuses=statuses)


class TaskListService:
    """Answers the task list for one caller; reads only.

    Args:
        db: The request's session; only read.
        authorizer: Reads the matrix cells.
        roles: Reads the caller's effective task roles.
        catalog: The output-type catalog keywords are matched against.
        tasks: Reads the list; built over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        authorizer: Authorizer,
        roles: TaskRoleReader,
        catalog: OutputTypeCatalog,
        tasks: TaskRepository | None = None,
    ) -> None:
        self._db = db
        self._authorizer = authorizer
        self._roles = roles
        self._catalog = catalog
        self._tasks = tasks or TaskRepository(db)

    async def list_tasks(
        self, principal: Principal, query: TaskListQuery, locale: str
    ) -> PaginatedResponse[TaskListItem]:
        """Return one page of the tasks the caller may see, in the order asked for.

        All of them are ordered before the page is cut out, and counted in the same read, so
        neither the page nor the total goes with another moment.

        Args:
            principal: The authorized caller; only its account and system role are used.
            query: The conditions; ``output_type`` is already a catalog key.
            locale: The request's resolved language; the keyword is matched against the
                display text of this language only.

        Returns:
            The page; ``items`` is empty when ``offset`` is not below the total.

        Raises:
            ValueError: A stored status is not a task status (the database forbids it).
            Exception: Whatever reading the tasks, the roles or the matrix raises,
                unchanged: a failed read is a server fault, not a closed cell.
        """
        admin = principal.role == "super_admin"
        scope = TaskScope(member_id=None if admin else principal.user_id)
        found = await self._tasks.matching(scope, _filters(query, locale, self._catalog))
        ordered = await TASK_LIST_ORDER.sort(found, query.sort)
        rows = ordered[query.offset : query.offset + query.limit]
        items: list[TaskListItem] = []
        if rows:
            ids = [row.id for row in rows]
            roles = await self._roles.active_roles_by_task(self._db, ids, principal.user_id)
            cells = await self._authorizer.task_cells(PermissionKey.TASK_DETAIL_VIEW, self._db)
            items = [self._item(row, roles[row.id], cells, admin=admin) for row in rows]
        return PaginatedResponse[TaskListItem](
            items=items, total=len(ordered), limit=query.limit, offset=query.offset
        )

    @staticmethod
    def _item(
        row: TaskRow, roles: frozenset[TaskRole], cells: TaskCells, *, admin: bool
    ) -> TaskListItem:
        status = as_task_status(row.status)
        return TaskListItem(
            id=row.id,
            name=row.name,
            output_types=list(row.outputs),
            annotation_stage=stage_of(status),
            status=status,
            updated_at=row.updated_at,
            can_delete=status == "draft" and (admin or row.leads),
            can_view_detail=cells.allows(roles),
        )

    async def access(self, role: SystemRole) -> TaskListAccessData:
        """Return whether ``task.create`` is on for ``role``; a closed or missing cell is false.

        Args:
            role: The caller's system role, read from the authorized principal.

        Raises:
            Exception: Whatever the matrix provider raises, unchanged: a failed read is a
                server fault and is not reported as a closed cell.
        """
        allowed = await self._authorizer.allows_system_role(
            PermissionKey.TASK_CREATE, role, self._db
        )
        return TaskListAccessData(can_create_task=allowed)

    def output_type_catalog(self, locale: str) -> TaskOutputTypeCatalogData:
        """Return the output-type catalog named in ``locale``.

        Raises:
            KeyError: ``locale`` is not a supported locale.
        """
        return TaskOutputTypeCatalogData(output_types=list(self._catalog.options(locale)))


def get_task_list_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskListService:
    """FastAPI dependency: a ``TaskListService`` over the request's session."""
    return TaskListService(db, authorizer=authorizer, roles=TaskRoleReader(), catalog=catalog)
