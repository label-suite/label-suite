"""Response schemas of the dashboard module (api-contract §getDashboardEntryAccess)."""

from app.core.schemas import ResponseModel

__all__ = ["DashboardEntryAccessData"]


class DashboardEntryAccessData(ResponseModel):
    """The caller's own two permission cells that decide the dashboard's action entries.

    Nothing else about the matrix is part of it: no other cell, role, matrix version, task
    role or task identifier.

    Attributes:
        can_create_task: Whether the caller's system role has ``task.create`` on.
        can_view_task_list: Whether the caller's system role has ``task.list.view`` on.
    """

    can_create_task: bool
    can_view_task_list: bool
