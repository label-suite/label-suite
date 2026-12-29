"""An annotator's own answer to an item, as it is read back (spec 04-02 §自動儲存狀態 第 6 條).

This is the one file behind the workspace's reads that may touch an answer
(``tests/lint/test_annotation_list_readers.py``). It goes through ``current_record``, which gives a
record only to the annotator who holds the slot and wrote it, so whoever takes an item over
starts blank and does not see that anybody was there (Hard Rule 6). What is stored is given back
as it is, also when it would be refused today.

Why it cannot be changed is asked of the same ``AnswerLockReader`` as by a write, in the same
snapshot and without a lock. It is for the page to show; whether a write is taken is decided when it
comes.
"""

import uuid
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_lock_rules import final_by_role
from app.modules.task.answer_revision import encode
from app.modules.task.repository import (
    AnnotationRecordRow,
    AnnotationTaskRow,
    TaskMembershipRepository,
)
from app.modules.task.schemas import AnnotationAnswerData, AnnotationOutputData
from app.modules.task.schemas.annotation_answers import AnnotationAnswerLock
from app.modules.task.service.annotation_work import current_record
from app.modules.task.service.annotator_work import ShareKey
from app.modules.task.service.answer_lock import AnswerLockReader, LockTarget
from app.modules.task.work_states import RunType

__all__ = ["OwnAnswer", "answer_data", "own_answer"]


@dataclass(frozen=True, slots=True)
class OwnAnswer:
    """What was read of the caller's own answer.

    Attributes:
        slot_id: The slot.
        record: The live record; ``None`` before the first write.
        is_final: Whether another role of the caller keeps the answer from being changed once
            it is submitted.
        lock: Why it cannot be changed now, whoever its author is; ``None`` when it can. His
            own other role is no such reason, ``is_final`` has it.
    """

    slot_id: uuid.UUID
    record: AnnotationRecordRow | None = field(repr=False)
    is_final: bool
    lock: AnnotationAnswerLock | None


async def own_answer(
    db: AsyncSession,
    task: AnnotationTaskRow,
    user_id: uuid.UUID,
    share: ShareKey,
    slot_id: uuid.UUID,
    run_type: RunType,
) -> OwnAnswer:
    """Read the caller's own answer to a slot of their share; nothing is locked.

    Args:
        db: The caller's session, in the transaction the question is read in.
        task: The task as the caller sees it now.
        user_id: The caller; only his own other roles in the task are looked at.
        share: The caller's share of the run.
        slot_id: The slot, which the caller holds.
        run_type: The stage of the share's run.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    record = await current_record(db, task.task_id, share.run_id, slot_id, share.membership_id)
    others = await TaskMembershipRepository(db).other_roles(task.task_id, user_id, for_update=False)
    is_final = final_by_role(others, None if record is None else record.submitted_at)
    reason = await AnswerLockReader().reason(
        db,
        LockTarget(
            assignment_id=slot_id,
            run_type=run_type,
            is_running=task.is_running(run_type),
            is_submitted=record is not None and record.status == "submitted",
            is_final_by_role=is_final,
        ),
    )
    return OwnAnswer(slot_id, record, is_final, None if reason == "submission_final" else reason)


def answer_data(own: OwnAnswer) -> AnnotationAnswerData:
    """Return the answer as the response has it; a large one takes a while."""
    record = own.record
    if record is None:
        return AnnotationAnswerData(
            revision=encode(own.slot_id, None, 0),
            status="pending",
            saved_at=None,
            outputs=None,
            changeable_after_submission=not own.is_final,
            lock=own.lock,
        )
    return AnnotationAnswerData(
        revision=encode(own.slot_id, record.id, record.version),
        status="submitted" if record.status == "submitted" else "saved",
        saved_at=record.saved_at,
        outputs=[
            AnnotationOutputData.model_validate(
                {
                    "outputType": each["kind"],
                    "value": each["value"],
                    "bypassed": each["bypassed"],
                    "bypassReason": each["bypass_reason"],
                }
            )
            for each in record.answer_payload["outputs"]
        ],
        changeable_after_submission=not own.is_final,
        lock=own.lock,
    )
