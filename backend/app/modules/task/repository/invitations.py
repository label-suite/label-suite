"""Reads and writes of pending task member invitations (repository layer; B1, B4, B5).

An invitation row is added once the mail went out and deleted when it is accepted, removed, or
settled by adding the same Email with the same role. Sending it again replaces its link; nothing
else of it ever changes. Whatever ends a link, the caller adds its trace in the same transaction.
A trace is only ever added and looked up by its key. Only the hash of a link token is
stored. Nothing here commits: the caller owns the transaction.
"""

import typing
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CursorResult, delete, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMemberInvitation, TaskMemberInvitationTrace

__all__ = ["LAST_SENT_AT", "TaskInvitationRepository"]

LAST_SENT_AT = func.coalesce(TaskMemberInvitation.resent_at, TaskMemberInvitation.created_at)
"""When an invitation was last sent, which its 7 days count from."""


class TaskInvitationRepository:
    """Reads and writes ``task_member_invitation`` and its traces; never commits.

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

    async def find_trace(self, token_hash: str) -> TaskMemberInvitationTrace | None:
        """Return the trace of the link whose code hashes to ``token_hash``, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found: TaskMemberInvitationTrace | None = await self._session.scalar(
            select(TaskMemberInvitationTrace).where(
                TaskMemberInvitationTrace.token_hash == token_hash
            )
        )
        return found

    async def add_trace(self, trace: TaskMemberInvitationTrace) -> None:
        """Add the trace of a link that no longer works, or never did, and flush it.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        self._session.add(trace)
        await self._session.flush()

    async def replace_token(
        self, task_id: uuid.UUID, invitation_id: uuid.UUID, token_hash: str, resent_at: datetime
    ) -> bool:
        """Give one invitation of the task a new link, valid from ``resent_at``.

        Returns:
            Whether the invitation was there.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskMemberInvitation)
            .where(
                TaskMemberInvitation.id == invitation_id,
                TaskMemberInvitation.task_id == task_id,
            )
            .values(token_hash=token_hash, resent_at=resent_at)
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def consume(
        self, task_id: uuid.UUID, invitation_id: uuid.UUID, token_hash: str, sent_after: datetime
    ) -> bool:
        """Delete one invitation of the task if ``token_hash`` is still its working link.

        Comparing the code again closes the gap between reading the invitation and holding the
        task's lock: one that was sent again in between has another code and is left alone.

        Args:
            task_id: The task, locked by the caller.
            invitation_id: The invitation read before the lock.
            token_hash: The hash of the code that was presented.
            sent_after: An invitation last sent at or before this moment has expired.

        Returns:
            Whether a row was deleted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            delete(TaskMemberInvitation).where(
                TaskMemberInvitation.id == invitation_id,
                TaskMemberInvitation.task_id == task_id,
                TaskMemberInvitation.token_hash == token_hash,
                LAST_SENT_AT > sent_after,
            )
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def delete(self, task_id: uuid.UUID, invitation_id: uuid.UUID) -> tuple[str, str] | None:
        """Delete one invitation of the task, expired or not.

        Returns:
            The hash of its link code and its role, for the trace; ``None`` when there was no
            such row.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            delete(TaskMemberInvitation)
            .where(
                TaskMemberInvitation.id == invitation_id,
                TaskMemberInvitation.task_id == task_id,
            )
            .returning(TaskMemberInvitation.token_hash, TaskMemberInvitation.task_role)
        )
        row = result.one_or_none()
        return None if row is None else (row.token_hash, row.task_role)

    async def delete_matching(self, task_id: uuid.UUID, email: str, task_role: str) -> str | None:
        """Delete the task's invitation of ``email`` with ``task_role``, expired or not.

        Args:
            task_id: The task.
            email: A normalised Email.
            task_role: The invited role.

        Returns:
            The hash of its link code, for the trace; ``None`` when there was none.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            delete(TaskMemberInvitation)
            .where(
                TaskMemberInvitation.task_id == task_id,
                TaskMemberInvitation.email == email,
                TaskMemberInvitation.task_role == task_role,
            )
            .returning(TaskMemberInvitation.token_hash)
        )
        found: str | None = result.scalar_one_or_none()
        return found
