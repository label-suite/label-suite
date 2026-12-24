"""Writing an annotator's answer (repository layer; annotation-submission D2).

``AnnotationWriteRepository`` has the steps of one write in the global lock order:
``touch_membership`` locks the annotator's own role, ``lock_slot`` the slot, and
``write_record`` leaves the answer. What another table says about a locked row is asked in a
statement of its own (``standing``), because after a wait PostgreSQL reads only the locked row
again and judges everything else by the snapshot from before it. The task is never locked, so
annotators do not wait for each other. Nothing here commits: the caller owns the transaction.
"""

import typing
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import CursorResult, exists, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository.annotation_work import AnnotationRecordRow
from app.modules.task.repository.memberships import active_membership

__all__ = ["AnnotationWriteRepository", "LockedSlot", "RecordValues", "SlotStanding"]


@dataclass(frozen=True, slots=True)
class LockedSlot:
    """A slot whose row this transaction has locked, held by ``membership_id``."""

    id: uuid.UUID
    task_id: uuid.UUID
    run_id: uuid.UUID
    membership_id: uuid.UUID


@dataclass(frozen=True, slots=True)
class SlotStanding:
    """What else decides about a slot: its task's status and whether it was excluded."""

    task_status: str
    is_excluded: bool


@dataclass(frozen=True, slots=True)
class RecordValues:
    """What one write leaves in a record.

    Attributes:
        answer_payload: The whole answer.
        status: ``saved`` or ``submitted``.
        at: When it was written.
    """

    answer_payload: dict[str, Any]
    status: Literal["saved", "submitted"]
    at: datetime


class AnnotationWriteRepository:
    """Writes one annotator's answer; never commits.

    Args:
        session: The async session of the write's transaction.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def touch_membership(
        self, task_id: uuid.UUID, user_id: uuid.UUID, task_role: TaskRole, at: datetime
    ) -> uuid.UUID | None:
        """Lock the user's effective membership of ``task_role`` by moving its last activity.

        ``updated_at`` is written back as it was: it says when the role's status last changed,
        and whether a submitted answer may still be changed is decided by it. The model would
        move it with every update, so any other update of a membership has to do the same.

        When the ``UPDATE`` had to wait, PostgreSQL re-reads the membership but judges whether
        the task is archived by the snapshot from before the wait. So that is read once more, in
        a statement that starts after the row is locked.

        Args:
            task_id: The task.
            user_id: The account that works.
            task_role: The role it works in.
            at: The new ``last_activity_at``.

        Returns:
            The membership, or ``None`` when the role is not effective. Then the caller rolls
            back: the row may have been written all the same.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        membership_id = await self._session.scalar(
            update(TaskMembership)
            .where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == task_role,
                active_membership(user_id),
            )
            .values(last_activity_at=at, updated_at=TaskMembership.updated_at)
            .returning(TaskMembership.id)
            .execution_options(synchronize_session=False)
        )
        if membership_id is None:
            return None
        return await self._session.scalar(
            select(TaskMembership.id).where(
                TaskMembership.id == membership_id, active_membership(user_id)
            )
        )

    async def lock_slot(
        self,
        task_id: uuid.UUID,
        run_id: uuid.UUID,
        item_id: uuid.UUID,
        membership_id: uuid.UUID,
    ) -> LockedSlot | None:
        """Lock the slot of an item that the membership holds now.

        Only columns of the slot itself are compared, because after a wait PostgreSQL reads
        only the locked row again. Everything else is for ``standing``, afterwards.

        Returns:
            The slot, or ``None`` when the membership holds none of that item in that run.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        slot_id = await self._session.scalar(
            select(slot.id)
            .where(
                slot.task_id == task_id,
                slot.task_run_id == run_id,
                slot.dataset_item_id == item_id,
                slot.assignee_membership_id == membership_id,
            )
            .order_by(slot.slot_no)
            .limit(1)
            .with_for_update()
        )
        return None if slot_id is None else LockedSlot(slot_id, task_id, run_id, membership_id)

    async def standing(self, slot: LockedSlot) -> SlotStanding:
        """Return what else decides about a locked slot, as committed now.

        Raises:
            sqlalchemy.exc.NoResultFound: The task is gone; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        excluded = exists().where(TaskAnnotationExclusion.assignment_id == slot.id)
        row = (
            await self._session.execute(
                select(Task.status, excluded.label("excluded")).where(Task.id == slot.task_id)
            )
        ).one()
        return SlotStanding(row.status, bool(row.excluded))

    async def write_record(
        self, slot: LockedSlot, before: AnnotationRecordRow | None, values: RecordValues
    ) -> AnnotationRecordRow:
        """Write the answer of a locked slot and flush it.

        ``submitted_at`` is the time of the first submission and is never changed after it.

        Args:
            slot: The slot.
            before: Its record as read under the lock; ``None`` adds the first one.
            values: What to write.

        Returns:
            The record as it is now, one version on.

        Raises:
            LookupError: ``before`` is not what is stored; it was not read under the lock.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        first = None if before is None else before.submitted_at
        written = AnnotationRecordRow(
            id=uuid.uuid4() if before is None else before.id,
            author_membership_id=slot.membership_id,
            status=values.status,
            answer_payload=values.answer_payload,
            version=1 if before is None else before.version + 1,
            saved_at=values.at,
            submitted_at=values.at if first is None and values.status == "submitted" else first,
        )
        changed = {
            "answer_payload": written.answer_payload,
            "version": written.version,
            "status": written.status,
            "saved_at": written.saved_at,
            "submitted_at": written.submitted_at,
        }
        if before is None:
            self._session.add(
                AnnotationRecord(
                    id=written.id,
                    task_id=slot.task_id,
                    run_id=slot.run_id,
                    assignment_id=slot.id,
                    author_membership_id=slot.membership_id,
                    **changed,
                )
            )
            await self._session.flush()
            return written
        result = await self._session.execute(
            update(AnnotationRecord)
            .where(
                AnnotationRecord.id == before.id,
                AnnotationRecord.version == before.version,
                AnnotationRecord.status == before.status,
            )
            .values(**changed)
            .execution_options(synchronize_session=False)
        )
        if typing.cast("CursorResult[Any]", result).rowcount != 1:
            raise LookupError("a record read under its slot's lock was not changed")
        return written
