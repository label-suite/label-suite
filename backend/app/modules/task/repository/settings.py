"""Task-settings reads of the task module (repository layer; B1, B4, B5).

``TaskSettingsRepository.find_settings`` reads an open task with its current configuration
version in one ``SELECT``; the composite key from the task to its current version keeps the
version the task's own. ``update_current`` writes the task in one conditional ``UPDATE``
that decides and writes together: an open draft, still at the ``updated_at`` the caller
compared, with the caller as an effective project leader (``active_membership``).
``add_config_version`` adds the next version. Nothing here commits: the caller owns the
transaction.
"""

import typing
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import CursorResult, and_, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskConfigVersion, TaskMembership
from app.modules.task.repository.memberships import active_membership

__all__ = ["TaskCurrentValues", "TaskSettingsRepository", "TaskSettingsRow"]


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


@dataclass(frozen=True)
class TaskCurrentValues:
    """What a settings save writes on the task row.

    Attributes:
        name: The task name.
        config_version_id: The current configuration version; the stored one when the
            configuration did not change.
        sampling_value: Records sampled per round.
    """

    name: str
    config_version_id: uuid.UUID
    sampling_value: int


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

    async def update_current(
        self,
        task_id: uuid.UUID,
        *,
        expected_updated_at: datetime,
        leader_user_id: uuid.UUID,
        values: TaskCurrentValues,
        now: datetime,
    ) -> bool:
        """Write ``values`` and ``now`` on the task in one conditional ``UPDATE``.

        The row changes only while the task is an open draft whose ``updated_at`` is still
        ``expected_updated_at`` and ``leader_user_id`` is one of its effective project
        leaders, so a save after anything changed in between writes nothing.

        Args:
            task_id: The task.
            expected_updated_at: The ``updated_at`` the caller compared its revision with.
            leader_user_id: The caller, who must still lead the task.
            values: The name, current configuration version and sample to write.
            now: The new ``updated_at``.

        Returns:
            Whether one row was written.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        leads = exists().where(
            TaskMembership.task_id == Task.id,
            TaskMembership.task_role == "project_leader",
            active_membership(leader_user_id),
        )
        result = await self._session.execute(
            update(Task)
            .where(
                Task.id == task_id,
                Task.status == "draft",
                Task.archived_at.is_(None),
                Task.updated_at == expected_updated_at,
                leads,
            )
            .values(
                name=values.name,
                current_config_version_id=values.config_version_id,
                sampling_value=values.sampling_value,
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def add_config_version(
        self,
        task_id: uuid.UUID,
        *,
        version_id: uuid.UUID,
        payload: Mapping[str, Any],
        digest: str,
        now: datetime,
    ) -> int:
        """Add the task's next configuration version and flush it.

        Call it after ``update_current`` wrote the row, which holds the task's write lock,
        so two saves cannot take the same number; the task's pointer to the version is
        checked on commit.

        Args:
            task_id: The task.
            version_id: The new version's ID, already written as the task's current one.
            payload: The new ``config_payload``.
            digest: Its ``content_digest``.
            now: Its ``created_at``.

        Returns:
            The new version number.

        Raises:
            sqlalchemy.exc.IntegrityError: The number is taken (a concurrent save).
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        highest = await self._session.scalar(
            select(func.max(TaskConfigVersion.version_no)).where(
                TaskConfigVersion.task_id == task_id
            )
        )
        number = (highest or 0) + 1
        self._session.add(
            TaskConfigVersion(
                id=version_id,
                task_id=task_id,
                version_no=number,
                config_payload=dict(payload),
                content_digest=digest,
                created_at=now,
            )
        )
        await self._session.flush()
        return number
