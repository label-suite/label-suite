"""Reads and writes of the guideline and sampling sections (repository layer; B1, B4, B5).

``GuidelineRow`` is a guideline version as the settings read it. ``TaskSectionRepository``
reads a version of an open task's guideline, writes the guideline section in one
conditional ``UPDATE`` that decides and writes together (allowed status, unchanged
``updated_at``, the caller still an effective project leader) and adds the next guideline
version; it also reads the last isolation change of a task from ``audit_events``
(``core``'s table, read the way the operation log reads it). Nothing here commits: the
caller owns the transaction.
"""

import typing
import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, CursorResult, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.task.models import Task, TaskGuidelineVersion, TaskMembership
from app.modules.task.repository.memberships import active_membership

__all__ = [
    "ISOLATION_CHANGED",
    "GuidelineRow",
    "SamplingValues",
    "TaskSectionRepository",
    "leads_task",
]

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


def guideline_row(version: TaskGuidelineVersion) -> GuidelineRow:
    """Return the read-only view of a guideline version."""
    return GuidelineRow(
        id=version.id,
        version_no=version.version_no,
        annotator_text=version.annotator_guideline_text,
        annotator_assets=tuple(version.annotator_guideline_assets),
        reviewer_text=version.reviewer_guideline_text,
        reviewer_assets=tuple(version.reviewer_guideline_assets),
        content_digest=version.content_digest,
    )


def leads_task(user_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the ``EXISTS`` that ``user_id`` is an effective project leader of ``Task``."""
    return exists().where(
        TaskMembership.task_id == Task.id,
        TaskMembership.task_role == "project_leader",
        active_membership(user_id),
    )


@dataclass(frozen=True)
class SamplingValues:
    """What a sampling save writes on the task row.

    Attributes:
        sampling_value: Records sampled per round.
        min_annotators: The fewest annotators per record.
        isolation_enabled: Whether data isolation is on.
        reset_setting_keys: The reset marks left after the save.
        agreement_overrides: Every target threshold by output type; replaces the stored
            ones.
    """

    sampling_value: int
    min_annotators: int
    isolation_enabled: bool
    reset_setting_keys: tuple[str, ...]
    agreement_overrides: dict[str, float]


class TaskSectionRepository:
    """Reads and writes the guideline and sampling sections of a task; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_guideline(self, task_id: uuid.UUID, version_no: int) -> GuidelineRow | None:
        """Return version ``version_no`` of an open task's guideline, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        version = await self._session.scalar(
            select(TaskGuidelineVersion)
            .join(Task, Task.id == TaskGuidelineVersion.task_id)
            .where(
                TaskGuidelineVersion.task_id == task_id,
                TaskGuidelineVersion.version_no == version_no,
                Task.archived_at.is_(None),
            )
        )
        return None if version is None else guideline_row(version)

    async def update_guideline(
        self,
        task_id: uuid.UUID,
        *,
        expected_updated_at: datetime,
        leader_user_id: uuid.UUID,
        allowed: Collection[str],
        version_id: uuid.UUID,
        force_guideline: bool,
        now: datetime,
    ) -> bool:
        """Point the task at ``version_id`` and store ``force_guideline`` in one ``UPDATE``.

        The row changes only while the task is open, its status is in ``allowed``, its
        ``updated_at`` is still ``expected_updated_at`` and ``leader_user_id`` is one of
        its effective project leaders.

        Returns:
            Whether one row was written.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(Task)
            .where(
                Task.id == task_id,
                Task.status.in_(list(allowed)),
                Task.archived_at.is_(None),
                Task.updated_at == expected_updated_at,
                leads_task(leader_user_id),
            )
            .values(
                current_guideline_version_id=version_id,
                force_guideline=force_guideline,
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def add_guideline_version(
        self,
        task_id: uuid.UUID,
        *,
        version_id: uuid.UUID,
        contents: Mapping[str, Any],
        digest: str,
        now: datetime,
    ) -> int:
        """Add the task's next guideline version and flush it.

        Call it after ``update_guideline`` wrote the row, which holds the task's write
        lock, so two saves cannot take the same number; the task's pointer to the version
        is checked on commit.

        Args:
            task_id: The task.
            version_id: The new version's ID, already written as the task's current one.
            contents: The two texts and two attachment lists, by column name.
            digest: Their ``content_digest``.
            now: Its ``created_at``.

        Returns:
            The new version number.

        Raises:
            sqlalchemy.exc.IntegrityError: The number is taken (a concurrent save).
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        highest = await self._session.scalar(
            select(func.max(TaskGuidelineVersion.version_no)).where(
                TaskGuidelineVersion.task_id == task_id
            )
        )
        number = (highest or 0) + 1
        self._session.add(
            TaskGuidelineVersion(
                id=version_id,
                task_id=task_id,
                version_no=number,
                content_digest=digest,
                created_at=now,
                **dict(contents),
            )
        )
        await self._session.flush()
        return number

    async def update_sampling(
        self,
        task_id: uuid.UUID,
        *,
        expected_updated_at: datetime,
        leader_user_id: uuid.UUID,
        values: SamplingValues,
        now: datetime,
    ) -> bool:
        """Write the sampling section in one conditional ``UPDATE``.

        The row changes only while the task is an open draft whose ``updated_at`` is still
        ``expected_updated_at`` and ``leader_user_id`` is one of its effective project
        leaders.

        Returns:
            Whether one row was written.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(Task)
            .where(
                Task.id == task_id,
                Task.status == "draft",
                Task.archived_at.is_(None),
                Task.updated_at == expected_updated_at,
                leads_task(leader_user_id),
            )
            .values(
                sampling_value=values.sampling_value,
                min_annotators=values.min_annotators,
                isolation_enabled=values.isolation_enabled,
                reset_setting_keys=list(values.reset_setting_keys),
                target_agreement_overrides=dict(values.agreement_overrides),
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def touch_draft(
        self,
        task_id: uuid.UUID,
        *,
        expected_updated_at: datetime,
        leader_user_id: uuid.UUID,
        now: datetime,
    ) -> bool:
        """Move an open draft's ``updated_at`` on in one conditional ``UPDATE``.

        A save that writes another table (the review roster) takes the task's write lock
        and moves its ``revision`` this way, under the same conditions as the other saves.

        Returns:
            Whether one row was written.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(Task)
            .where(
                Task.id == task_id,
                Task.status == "draft",
                Task.archived_at.is_(None),
                Task.updated_at == expected_updated_at,
                leads_task(leader_user_id),
            )
            .values(updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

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
