"""Writing a new task and its replay record (repository layer; B1, B4, B5).

``add_task`` writes the five rows of one creation: the task, its first configuration and
guideline versions, the creator's project-leader membership and the replay record. No
relationship ties the models, so the unit of work would not order the inserts; the task
is flushed first because each version's, the membership's and the record's ``task_id``
is checked at once, while the task's two composite keys to its current versions are
deferred to the commit. Nothing here commits: the service owns the transaction.
"""

import uuid

from sqlalchemy import ColumnElement, delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMembership,
)

__all__ = ["TaskCreationRepository"]


class TaskCreationRepository:
    """Reads and writes ``task_creation_request`` and adds a new task; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_request(self, user_id: uuid.UUID, key: uuid.UUID) -> TaskCreationRequest | None:
        """Return the account's replay record of ``key``, expired or not, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.scalars(
            select(TaskCreationRequest).where(
                TaskCreationRequest.user_id == user_id,
                TaskCreationRequest.idempotency_key == key,
            )
        )
        return result.one_or_none()

    async def delete_request(self, request_id: uuid.UUID) -> None:
        """Delete one replay record; the task it created stays.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        await self._session.execute(
            delete(TaskCreationRequest)
            .where(TaskCreationRequest.id == request_id)
            .execution_options(synchronize_session=False)
        )

    async def add_task(
        self,
        task: Task,
        config: TaskConfigVersion,
        guideline: TaskGuidelineVersion,
        leader: TaskMembership,
        request: TaskCreationRequest,
    ) -> None:
        """Add the five rows of one creation, the task first, and flush them.

        Args:
            task: The new task, pointing at ``config`` and ``guideline``.
            config: Its configuration version 1.
            guideline: Its guideline version 1.
            leader: The creator's active project-leader membership.
            request: The replay record of this creation.

        Raises:
            sqlalchemy.exc.IntegrityError: A row breaks a constraint checked at once, such
                as a second record of the same account and key.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        self._session.add(task)
        await self._session.flush()
        self._session.add_all([config, guideline, leader, request])
        await self._session.flush()

    async def bind_dataset(
        self, task_id: uuid.UUID, version_id: uuid.UUID, condition: ColumnElement[bool]
    ) -> bool:
        """Bind a dataset version to a task that has none; return whether it was bound.

        The task keeps the ``updated_at`` its creation gave it.

        Args:
            task_id: The new task.
            version_id: The version.
            condition: What must hold for it; the dataset module says when it is sealed.

        Raises:
            sqlalchemy.exc.IntegrityError: Another task has the version already.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        bound = await self._session.scalar(
            update(Task)
            .where(Task.id == task_id, Task.dataset_version_id.is_(None), condition)
            # Not a change of its own: without this the column's ``onupdate`` reads the clock.
            .values(dataset_version_id=version_id, updated_at=Task.updated_at)
            .returning(Task.id)
            .execution_options(synchronize_session=False)
        )
        return bound is not None

    async def dataset_version_of(self, task_id: uuid.UUID) -> uuid.UUID | None:
        """Return the dataset version a task is bound to, or ``None``."""
        return await self._session.scalar(select(Task.dataset_version_id).where(Task.id == task_id))
