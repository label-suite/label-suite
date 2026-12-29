"""Writes of task memberships, serialized by the task row (repository layer; design D7).

``lock_task`` is the first write of every member change: one conditional ``UPDATE`` of the
task's ``updated_at``, which takes the row lock on PostgreSQL and the write lock on SQLite,
so two changes to one task's members run one after the other and the last-leader rule
cannot be raced. ``hold_task`` takes the same lock and moves nothing. ``lock_task`` is also the
moment-of-write check of the caller's authorization: a caller disabled or removed in between is
refused. ``lock_member`` then locks the one membership a change is about, before its time is
read. The other writes are conditional too and report whether they changed a row. Nothing here
commits: the caller owns the transaction.
"""

import typing
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CursorResult, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.core.permissions import TaskRole
from app.modules.task.models import Task, TaskMembership
from app.modules.task.repository.sections import leads_task

__all__ = ["TaskMemberWriteRepository"]


def _changed(result: object) -> bool:
    return int(typing.cast("CursorResult[Any]", result).rowcount) == 1


class TaskMemberWriteRepository:
    """Writes ``task_membership`` under the task's lock; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def lock_task(
        self, task_id: uuid.UUID, leader_user_id: uuid.UUID | None, now: datetime
    ) -> bool:
        """Lock the open task's row by moving its ``updated_at`` to ``now``.

        When the ``UPDATE`` had to wait, PostgreSQL re-reads the task's row but judges the
        ``EXISTS`` on ``task_membership`` by the snapshot from before the wait. So whether the
        caller still leads the task is read once more, in a statement that starts after the
        lock is held; every member change takes the same lock, so that answer stands.

        Args:
            task_id: The task.
            leader_user_id: The caller, who must be an effective project leader of the
                task; ``None`` asks only that the task is open: accepting an invitation, or
                archiving as a system administrator.
            now: The new ``updated_at``.

        Returns:
            Whether the row was locked for this caller. On ``False`` the caller rolls back:
            the row may have been locked for someone who no longer leads the task.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        statement = update(Task).where(Task.id == task_id, Task.archived_at.is_(None))
        if leader_user_id is not None:
            statement = statement.where(leads_task(leader_user_id))
        result = await self._session.execute(
            statement.values(updated_at=now).execution_options(synchronize_session=False)
        )
        if not _changed(result):
            return False
        if leader_user_id is None:
            return True
        still_leads = await self._session.scalar(
            select(Task.id).where(Task.id == task_id, leads_task(leader_user_id))
        )
        return still_leads is not None

    async def hold_task(self, task_id: uuid.UUID) -> bool:
        """Lock the open task's row and leave it as it is, its ``updated_at`` too.

        The lock is that of ``lock_task``: one waits for the other. An annotator's task cards
        stand in the order of ``updated_at``, so an action that nobody may notice, such as sending
        a review, must not move it. The value is written back on purpose: without it the column's
        ``onupdate`` would.

        Returns:
            Whether the task is there and open.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(Task)
            .where(Task.id == task_id, Task.archived_at.is_(None))
            .values(updated_at=Task.updated_at)
            .execution_options(synchronize_session=False)
        )
        return _changed(result)

    async def lock_member(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> None:
        """Lock one membership of the task, before the time of a change to it is read.

        The member may hold the row to submit an answer, and does not hold the task's. The lock
        is ``FOR NO KEY UPDATE``: it holds back every change of the row, but no new row whose
        foreign key points at it, which could deadlock with work being assigned to the member.
        SQLite has no row locks; there ``lock_task`` already holds the write lock. A membership
        that is not there locks nothing, and the caller finds that out when it reads the row.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        await self._session.execute(
            select(TaskMembership.id)
            .where(TaskMembership.id == membership_id, TaskMembership.task_id == task_id)
            .with_for_update(key_share=True)
        )

    async def add_active(
        self, task_id: uuid.UUID, user_id: uuid.UUID, task_role: TaskRole, now: datetime
    ) -> uuid.UUID:
        """Add an active membership and flush it.

        Returns:
            The new membership's ID.

        Raises:
            sqlalchemy.exc.IntegrityError: The account already holds the role in the task
                (the partial unique index); the caller rolls back.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        membership_id = uuid.uuid4()
        self._session.add(
            TaskMembership(
                id=membership_id,
                task_id=task_id,
                user_id=user_id,
                task_role=task_role,
                membership_status="active",
                created_at=now,
                updated_at=now,
            )
        )
        await self._session.flush()
        return membership_id

    async def set_status(
        self,
        task_id: uuid.UUID,
        membership_id: uuid.UUID,
        from_status: str,
        to_status: str,
        now: datetime,
    ) -> bool:
        """Move one membership of the task from ``from_status`` to ``to_status``.

        Returns:
            Whether the row was changed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskMembership)
            .where(
                TaskMembership.id == membership_id,
                TaskMembership.task_id == task_id,
                TaskMembership.membership_status == from_status,
            )
            .values(membership_status=to_status, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _changed(result)

    async def mark_removed(
        self, task_id: uuid.UUID, membership_id: uuid.UUID, now: datetime
    ) -> bool:
        """Mark an active or disabled membership of the task ``removed``; the row stays.

        Returns:
            Whether the row was changed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskMembership)
            .where(
                TaskMembership.id == membership_id,
                TaskMembership.task_id == task_id,
                TaskMembership.membership_status.in_((constant("active"), constant("disabled"))),
            )
            .values(membership_status="removed", updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _changed(result)
