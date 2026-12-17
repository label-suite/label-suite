"""Reads and writes of pending task member invitations (repository layer; B1, B4, B5).

An invitation row is never updated: it is added once the mail went out and deleted when it
is accepted, removed, or settled by adding the same Email with the same role. Only the hash
of the link token is stored. Nothing here commits: the caller owns the transaction.
"""

import typing
import uuid
from typing import Any

from sqlalchemy import CursorResult, delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMemberInvitation

__all__ = ["TaskInvitationRepository"]


class TaskInvitationRepository:
    """Reads and writes ``task_member_invitation``; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, invitation: TaskMemberInvitation) -> None:
        """Add one invitation and flush it.

        Raises:
            sqlalchemy.exc.IntegrityError: The task already has a pending invitation of
                that Email with that role, or the token hash is taken; the caller rolls
                back.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        self._session.add(invitation)
        await self._session.flush()

    async def pending_exists(self, task_id: uuid.UUID, email: str, task_role: str) -> bool:
        """Return whether the task has a pending invitation of ``email`` with ``task_role``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.scalar(
            select(
                exists().where(
                    TaskMemberInvitation.task_id == task_id,
                    TaskMemberInvitation.email == email,
                    TaskMemberInvitation.task_role == task_role,
                )
            )
        )
        return bool(found)

    async def find(
        self, task_id: uuid.UUID, invitation_id: uuid.UUID
    ) -> TaskMemberInvitation | None:
        """Return one invitation of the task, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found: TaskMemberInvitation | None = await self._session.scalar(
            select(TaskMemberInvitation)
            .where(
                TaskMemberInvitation.id == invitation_id,
                TaskMemberInvitation.task_id == task_id,
            )
            .execution_options(populate_existing=True)
        )
        return found

    async def find_by_token_hash(self, token_hash: str) -> TaskMemberInvitation | None:
        """Return the invitation whose link code hashes to ``token_hash``, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found: TaskMemberInvitation | None = await self._session.scalar(
            select(TaskMemberInvitation).where(TaskMemberInvitation.token_hash == token_hash)
        )
        return found

    async def delete(self, task_id: uuid.UUID, invitation_id: uuid.UUID) -> bool:
        """Delete one invitation of the task.

        Returns:
            Whether a row was deleted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            delete(TaskMemberInvitation).where(
                TaskMemberInvitation.id == invitation_id,
                TaskMemberInvitation.task_id == task_id,
            )
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def delete_matching(self, task_id: uuid.UUID, email: str, task_role: str) -> int:
        """Delete the task's pending invitation of ``email`` with ``task_role``, if any.

        Args:
            task_id: The task.
            email: A normalised Email.
            task_role: The invited role.

        Returns:
            How many rows were deleted (0 or 1).

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            delete(TaskMemberInvitation).where(
                TaskMemberInvitation.task_id == task_id,
                TaskMemberInvitation.email == email,
                TaskMemberInvitation.task_role == task_role,
            )
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount)
