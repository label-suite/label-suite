"""Task-settings reads of the task module (repository layer; B1, B4, B5).

``TaskSettingsRepository.find_settings`` reads an open task with its current configuration
version in one ``SELECT``; the composite key from the task to its current version keeps the
version the task's own. Nothing here commits: the caller owns the transaction.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskConfigVersion

__all__ = ["TaskSettingsRepository", "TaskSettingsRow"]


@dataclass(frozen=True)
class TaskSettingsRow:
    """An open task and its current configuration version, as the settings read them.

    Attributes:
        id: The task ID.
        name: The task name.
        status: The stored status.
        created_by_user_id: The account that created the task.
        created_at: When the task was created (UTC).
        updated_at: When the task last changed (UTC); the source of ``revision``.
        sampling_value: Records sampled per round.
        config_version_id: The current configuration version.
        config_payload: That version's ``config_payload``.
        content_digest: That version's digest.
    """

    id: uuid.UUID
    name: str
    status: str
    created_by_user_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    sampling_value: int
    config_version_id: uuid.UUID
    config_payload: dict[str, Any]
    content_digest: str


class TaskSettingsRepository:
    """Reads a task's settings; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_settings(self, task_id: uuid.UUID) -> TaskSettingsRow | None:
        """Return the open task and its current configuration version, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        row = (
            await self._session.execute(
                select(
                    Task.id,
                    Task.name,
                    Task.status,
                    Task.created_by_user_id,
                    Task.created_at,
                    Task.updated_at,
                    Task.sampling_value,
                    TaskConfigVersion.id.label("config_version_id"),
                    TaskConfigVersion.config_payload,
                    TaskConfigVersion.content_digest,
                )
                .join(
                    TaskConfigVersion,
                    and_(
                        TaskConfigVersion.id == Task.current_config_version_id,
                        TaskConfigVersion.task_id == Task.id,
                    ),
                )
                .where(Task.id == task_id, Task.archived_at.is_(None))
            )
        ).first()
        if row is None:
            return None
        return TaskSettingsRow(
            id=row.id,
            name=row.name,
            status=row.status,
            created_by_user_id=row.created_by_user_id,
            created_at=row.created_at,
            updated_at=row.updated_at,
            sampling_value=row.sampling_value,
            config_version_id=row.config_version_id,
            config_payload=dict(row.config_payload),
            content_digest=row.content_digest,
        )
