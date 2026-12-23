"""Task-settings reads of the task module (repository layer; B1, B4, B5).

``TaskSettingsRepository.find_settings`` reads an open task with its current configuration
and guideline versions in one ``SELECT``; the composite keys from the task to its current
versions keep the versions the task's own. ``update_current`` writes the task in one
conditional ``UPDATE`` that decides and writes together: an open draft, still at the
``updated_at`` the caller compared, with the caller as an effective project leader
(``active_membership``). ``add_config_version`` adds the next version and ``bind_dataset``
binds a dataset version, for a new task too. Nothing here commits: the caller owns the
transaction.
"""

import typing
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, CursorResult, and_, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskConfigVersion, TaskGuidelineVersion, TaskMembership
from app.modules.task.repository.memberships import active_membership
from app.modules.task.repository.sections import GuidelineRow

__all__ = ["TaskCurrentValues", "TaskSettingsRepository", "TaskSettingsRow"]


@dataclass(frozen=True)
class TaskSettingsRow:
    """An open task and its current versions, as the settings read them.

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
        min_annotators: The fewest annotators per record.
        isolation_enabled: Whether data isolation is on.
        force_guideline: Whether the guideline is shown before annotating starts.
        reset_setting_keys: The stored keys of the settings an impact confirmation reset.
        agreement_overrides: The stored target thresholds by output type.
        guideline: The current guideline version.
        dataset_version_id: The dataset version the task is bound to, or ``None``.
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
    min_annotators: int
    isolation_enabled: bool
    force_guideline: bool
    reset_setting_keys: tuple[str, ...]
    agreement_overrides: dict[str, float]
    guideline: GuidelineRow
    dataset_version_id: uuid.UUID | None


@dataclass(frozen=True)
class TaskCurrentValues:
    """What a settings save writes on the task row.

    Attributes:
        name: The task name.
        config_version_id: The current configuration version; the stored one when the
            configuration did not change.
        sampling_value: Records sampled per round.
        reset_setting_keys: The stored keys of the settings reset and not saved again.
        agreement_overrides: Every target threshold by output type; replaces the stored
            ones, so a save that does not reset them passes them on.
    """

    name: str
    config_version_id: uuid.UUID
    sampling_value: int
    reset_setting_keys: tuple[str, ...]
    agreement_overrides: Mapping[str, float]


class TaskSettingsRepository:
    """Reads a task's settings; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_settings(self, task_id: uuid.UUID) -> TaskSettingsRow | None:
        """Return the open task and its current configuration and guideline, or ``None``.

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
                    Task.min_annotators,
                    Task.isolation_enabled,
                    Task.force_guideline,
                    Task.reset_setting_keys,
                    Task.target_agreement_overrides,
                    Task.dataset_version_id,
                    TaskConfigVersion.id.label("config_version_id"),
                    TaskConfigVersion.config_payload,
                    TaskConfigVersion.content_digest,
                    TaskGuidelineVersion.id.label("guideline_id"),
                    TaskGuidelineVersion.version_no.label("guideline_version_no"),
                    TaskGuidelineVersion.annotator_guideline_text,
                    TaskGuidelineVersion.annotator_guideline_assets,
                    TaskGuidelineVersion.reviewer_guideline_text,
                    TaskGuidelineVersion.reviewer_guideline_assets,
                    TaskGuidelineVersion.content_digest.label("guideline_digest"),
                )
                .join(
                    TaskConfigVersion,
                    and_(
                        TaskConfigVersion.id == Task.current_config_version_id,
                        TaskConfigVersion.task_id == Task.id,
                    ),
                )
                .join(
                    TaskGuidelineVersion,
                    and_(
                        TaskGuidelineVersion.id == Task.current_guideline_version_id,
                        TaskGuidelineVersion.task_id == Task.id,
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
            min_annotators=row.min_annotators,
            isolation_enabled=row.isolation_enabled,
            force_guideline=row.force_guideline,
            reset_setting_keys=tuple(row.reset_setting_keys),
            agreement_overrides=dict(row.target_agreement_overrides),
            guideline=GuidelineRow(
                id=row.guideline_id,
                version_no=row.guideline_version_no,
                annotator_text=row.annotator_guideline_text,
                annotator_assets=tuple(row.annotator_guideline_assets),
                reviewer_text=row.reviewer_guideline_text,
                reviewer_assets=tuple(row.reviewer_guideline_assets),
                content_digest=row.guideline_digest,
            ),
            dataset_version_id=row.dataset_version_id,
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
            values: The name, configuration version, sample, reset marks and thresholds.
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
                reset_setting_keys=list(values.reset_setting_keys),
                target_agreement_overrides=dict(values.agreement_overrides),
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

    async def bind_dataset(
        self,
        task_id: uuid.UUID,
        version_id: uuid.UUID,
        condition: ColumnElement[bool],
        *,
        expected: uuid.UUID | None = None,
    ) -> bool:
        """Bind a dataset version to a task; return whether it was bound.

        The task keeps the ``updated_at`` the same transaction gave it.

        Args:
            task_id: The task.
            version_id: The version.
            condition: What must hold for it; the dataset module says when it is sealed.
            expected: The version the task must still be bound to, or ``None`` when it must
                have none.

        Raises:
            sqlalchemy.exc.IntegrityError: Another task has the version already.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        bound = await self._session.scalar(
            update(Task)
            .where(
                Task.id == task_id,
                Task.dataset_version_id.is_(None)
                if expected is None
                else Task.dataset_version_id == expected,
                condition,
            )
            # Not a change of its own: without this the column's ``onupdate`` reads the clock.
            .values(dataset_version_id=version_id, updated_at=Task.updated_at)
            .returning(Task.id)
            .execution_options(synchronize_session=False)
        )
        return bound is not None
