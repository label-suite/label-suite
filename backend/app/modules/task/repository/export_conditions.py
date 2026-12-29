"""Which exports are visible, listed and revoked (export-files design D11; spec 03-03 §匯出).

Each question is answered here and nowhere else: the download, the list of exports and the daily
clean-up put these conditions into their own statements over ``TaskExport``.
"""

from datetime import datetime

from sqlalchemy import ColumnElement, and_, exists, func, not_, or_

from app.core.db import constant
from app.modules.task.export_rules import retention_limit
from app.modules.task.models import Task, TaskExport, TaskMembership

__all__ = ["export_is_listed", "export_is_revoked", "export_is_visible"]


def export_is_visible(now: datetime) -> ColumnElement[bool]:
    """Return the condition that a record is not a calendar year old yet.

    The year runs from the export, or from the request when nothing was exported. The daily
    clean-up deletes what is not visible, so the two can never differ.
    """
    return func.coalesce(TaskExport.exported_at, TaskExport.requested_at) > retention_limit(now)


def export_is_listed(now: datetime) -> ColumnElement[bool]:
    """Return the condition that the list of exports shows a record; downloads never ask it.

    An export the request itself makes shows only once it is ready (spec 03-03 §匯出 52, 53).
    """
    return and_(export_is_visible(now), or_(TaskExport.status == "ready", TaskExport.is_background))


def export_is_revoked() -> ColumnElement[bool]:
    """Return the condition that an export is revoked now; it is stored nowhere (design D11).

    Its task is archived, or whoever exported leads the task no longer. The state of the
    platform account does not count.
    """
    archived = exists().where(Task.id == TaskExport.task_id, Task.archived_at.is_not(None))
    still_leads = exists().where(
        TaskMembership.task_id == TaskExport.task_id,
        TaskMembership.user_id == TaskExport.requested_by_user_id,
        TaskMembership.task_role == "project_leader",
        TaskMembership.membership_status == constant("active"),
    )
    return or_(archived.correlate(TaskExport), not_(still_leads.correlate(TaskExport)))
