"""Reads and writes of the guideline and sampling sections (repository layer; B1, B4, B5).

``GuidelineRow`` is a guideline version as the settings read it. ``TaskSectionRepository``
reads the last isolation change of a task from ``audit_events`` (``core``'s table, read the
way the operation log reads it). Nothing here commits: the caller owns the transaction.
"""

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent

__all__ = ["ISOLATION_CHANGED", "GuidelineRow", "TaskSectionRepository"]

ISOLATION_CHANGED = "task.isolation_changed"
"""The audit action of a change of a task's data isolation."""


@dataclass(frozen=True)
class GuidelineRow:
    """One guideline version of a task.

    Attributes:
        id: The version.
        version_no: Its number within the task.
        annotator_text: The annotator group's text.
        annotator_assets: The annotator group's attachments, in upload order: object key,
            file name, media type and byte size of each.
        reviewer_text: The reviewer group's text.
        reviewer_assets: The reviewer group's attachments, in the same shape.
        content_digest: The digest of the two texts and two attachment lists.
    """

    id: uuid.UUID
    version_no: int
    annotator_text: str
    annotator_assets: tuple[dict[str, Any], ...]
    reviewer_text: str
    reviewer_assets: tuple[dict[str, Any], ...]
    content_digest: str


class TaskSectionRepository:
    """Reads and writes the guideline and sampling sections of a task; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def last_isolation_change(self, task_id: uuid.UUID) -> AuditEvent | None:
        """Return the task's latest ``task.isolation_changed`` record, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found: AuditEvent | None = await self._session.scalar(
            select(AuditEvent)
            .where(AuditEvent.task_id == task_id, AuditEvent.action == ISOLATION_CHANGED)
            .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
            .limit(1)
        )
        return found
