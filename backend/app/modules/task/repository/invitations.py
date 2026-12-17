"""Reads and writes of pending task member invitations (repository layer; B1, B4, B5).

An invitation row is never updated: it is added once the mail went out and deleted when it
is accepted, removed, or settled by adding the same Email with the same role. Only the hash
of the link token is stored. Nothing here commits: the caller owns the transaction.
"""

import typing
import uuid
from typing import Any

from sqlalchemy import CursorResult, delete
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
