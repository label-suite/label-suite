"""Saving and submitting an annotator's answer (spec 04-02 §儲存草稿與提交; design D1, D2).

One write goes this way. First, in a snapshot that only reads: whether the item is the caller's
own now, and what the frozen settings and the item say. Then the answer is checked, off the event
loop and without a transaction, because neither settings nor item can change any more. Last, in a
transaction of its own: lock the caller's roles and the slot, ask once more whether both still
stand, and write the answer and its event.

- The task is never locked, so annotators do not wait for each other. The locks are taken in the
  global order: the annotator's role, the caller's other roles, slot, record.
- Whatever is asked of a table that is not locked is asked in a statement after the lock, because
  PostgreSQL judges it by the snapshot of its statement.
- Whether a review was sent is such a question: asked after the slot was locked and in a statement
  of its own (``AnswerLockReader``). Whoever sends one locks the same slot (``lock_for_review``), so
  only the first of the two stands (annotation-answer-lock D3).
- Content that is stored already, in the state that is asked for, is the first result again and
  writes nothing: a lost response, a second click and a second window are all answered by it.
- Every refusal rolls back, the last activity too. An item that is not the caller's is the same
  "not found" for every reason, and comes before anything that is wrong with the content.

The first submission begins a review and assigns it after the event and before the commit: it locks
the run last of all, so submissions of one run queue for that moment only (annotation-review-
assignment D4). Who got it is told after the commit and never to the annotator;
what waited from before is left to ``review_backlog``, after the response. The next item is
looked for after the commit: in a list of 200,000 with only the last one left it takes over a
second, and on SQLite everybody would wait for that (D6). Two windows that submit the last two items
at once may therefore both find nothing left. When the search fails, the same content sent again
looks once more and tells that everything is submitted, which nobody was told the first time.
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.answer_check import CheckedAnswer, SentOutput, answered_item, check_answer
from app.modules.task.answer_lock_rules import AnswerLock, OtherRole, final_by_role
from app.modules.task.answer_revision import AnswerRevision, decode, encode
from app.modules.task.answer_settings import answer_rules
from app.modules.task.errors import (
    AnnotationAlreadySubmittedError,
    AnnotationInvalidError,
    AnnotationVersionConflictError,
)
from app.modules.task.history_types import HistoryItem, HistoryWrite
from app.modules.task.item_fields import item_fields
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationRecordRow,
    AnnotationTaskRepository,
    AnnotationWorkRepository,
    AnnotationWriteRepository,
    AnnotatorShareRepository,
    CurrentCycle,
    LockedSlot,
    RecordValues,
    TaskMembershipRepository,
    TrialRoundRepository,
)
from app.modules.task.repository.next_item import NextItemRepository
from app.modules.task.schemas import AnnotationWriteRequest
from app.modules.task.service.annotation_events import AllSubmitted, after_all_submitted
from app.modules.task.service.annotation_tasks import find_granted_task, frozen_settings
from app.modules.task.service.annotator_work import ShareKey
from app.modules.task.service.answer_lock import LOCK_REFUSALS, AnswerLockReader, LockTarget
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.item_texts import AnsweringContent, ItemTextReader
from app.modules.task.service.problems import answer_error_details
from app.modules.task.service.review_assignment import ReviewAssignment
from app.modules.task.service.review_backlog import ReviewRun
from app.modules.task.service.run_progress_reader import RunningRun, running_run
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.statuses import as_task_status
from app.modules.task.work_states import RunType
from app.modules.task.work_timing import work_timing
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = [
    "AnnotationWriteService",
    "WriteAction",
    "WriteOutcome",
    "get_annotation_write_service",
]

_log = logging.getLogger(__name__)

type WriteAction = Literal["draft", "submission"]
"""Whether an answer is saved to go on with or submitted."""

type _Stored = Literal["saved", "submitted"]
_WANTED: Mapping[WriteAction, _Stored] = {"draft": "saved", "submission": "submitted"}


@dataclass(frozen=True, slots=True)
class WriteOutcome:
    """What is stored after a write.

    Attributes:
        status: Whether it is a draft or submitted.
        saved_at: When it was last written.
        revision: What the next write has to send.
        next_item_id: The caller's next item that is not submitted; ``None`` when there is
            none, and for a draft, which does not ask.
        backlog: Where to look for waiting reviews after the response; ``None`` when this
            began no review.
    """

    status: _Stored
    saved_at: datetime
    revision: str
    next_item_id: uuid.UUID | None
    backlog: ReviewRun | None


@dataclass(frozen=True, slots=True)
class _Question:
    """The caller's own item with what its answer is checked by."""

    task_id: uuid.UUID
    run_id: uuid.UUID
    run_type: RunType
    item_id: uuid.UUID
    is_pair: bool
    outputs: Sequence[WorkspaceOutput] = field(repr=False)
    content: AnsweringContent = field(repr=False)


@dataclass(frozen=True, slots=True)
class _Kept:
    """The answer as it is stored after a write, and whether that changed a submitted one."""

    slot: LockedSlot
    record: AnnotationRecordRow
    is_change: bool


def _shown_run(cycle: CurrentCycle | None, run_type: RunType) -> uuid.UUID | None:
    """Return the run a stage shows now, the one the item was found in."""
    if cycle is None:
        return None
    if run_type == "official_run":
        return cycle.official_run_id
    return None if cycle.latest_round is None else cycle.latest_round.run_id


def _is_current(revision: AnswerRevision, record: AnnotationRecordRow | None) -> bool:
    """Return whether the caller has seen the answer that is stored, or that there is none."""
    seen = (revision.record_id, revision.version)
    return seen == ((None, 0) if record is None else (record.id, record.version))


class AnnotationWriteService:
    """Writes the answers of one granted annotator; owns the transaction.

    Args:
        db: The request's session.
        catalog: The platform's output types and what each one declares.
        clock: The current time. It is read before the caller's role is locked, for the last
            activity, and once after it, for the answer and its event.
        locks: Says why an answer cannot be written.
        all_submitted: What is told, at least once, that an annotator has submitted everything.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        catalog: WorkspaceCatalog,
        clock: Clock = utc_now,
        locks: AnswerLockReader | None = None,
        all_submitted: AllSubmitted = after_all_submitted,
    ) -> None:
        self._db = db
        self._catalog = catalog
        self._clock = clock
        self._locks = locks or AnswerLockReader()
        self._all_submitted = all_submitted
        self._shares = AnnotatorShareRepository(db)
        self._next = NextItemRepository(db)
        self._writes = AnnotationWriteRepository(db)
        self._reviews = ReviewAssignment(db)

    async def write(
        self,
        grant: AccessGrant,
        run_type: RunType,
        item_id: str,
        body: AnnotationWriteRequest,
        action: WriteAction,
    ) -> WriteOutcome:
        """Save or submit the caller's whole answer to an item.

        Args:
            grant: The grant of an annotator.
            run_type: The stage the item belongs to.
            item_id: The item, as it came.
            body: The answer.
            action: What to do with it.

        Returns:
            What is stored now; the first result when the same was stored already.

        Raises:
            NotFoundError: The item is not the caller's own in this stage now, or the revision
                is of another slot; why is never told.
            AnnotationInvalidError: The answer does not fit the settings or the item, or is
                not complete; it has everything that is wrong.
            AnnotationFinalizedError: The answer is of the official run and settled.
            AnnotationRoundClosedError: The item's run is over.
            AnnotationInReviewError: A review of the submitted answer was sent.
            AnnotationSubmissionFinalError: The answer was submitted, and the caller has also
                been reviewing or leading the task since then.
            AnnotationAlreadySubmittedError: A draft of a submitted answer.
            AnnotationVersionConflictError: Another answer was stored since the revision.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        revision = decode(body.revision)
        question = await self._question(grant, run_type, item_id, revision)
        checked = await asyncio.to_thread(self._check, question, body, action)
        if checked.errors:
            raise AnnotationInvalidError(errors=answer_error_details(checked.errors))
        try:
            kept = await self._write(grant, question, checked.payload, revision, body, action)
            self._reviews.announce()
            following = await self._following(question, kept.slot, action)
        finally:
            await self._db.rollback()
        if action == "submission" and not kept.is_change and following is None:
            await self._tell(kept.slot)
        return WriteOutcome(
            status=_WANTED[action],
            saved_at=kept.record.saved_at,
            revision=encode(kept.slot.id, kept.record.id, kept.record.version),
            next_item_id=following,
            backlog=ReviewRun(question.task_id, question.run_id)
            if action == "submission" and not kept.is_change
            else None,
        )

    async def _question(
        self, grant: AccessGrant, run_type: RunType, item_id: str, revision: AnswerRevision
    ) -> _Question:
        """Read the caller's own item and its settings from one state of the database."""
        try:
            wanted = uuid.UUID(item_id)
        except ValueError:
            raise NotFoundError from None
        async with read_snapshot(self._db):
            row = await find_granted_task(AnnotationTaskRepository(self._db), grant)
            run_id = row.run_id(run_type)
            if run_id is None:
                raise NotFoundError
            slot_id = await self._shares.slot_of(ShareKey(row.membership_id, run_id), wanted)
            # A revision of another slot is of an earlier cycle or somebody else's; asked again
            # under the lock, but here too, because this comes before what is wrong inside.
            if slot_id is None or slot_id != revision.assignment_id:
                raise NotFoundError
            config = frozen_settings(row)
            return _Question(
                task_id=row.task_id,
                run_id=run_id,
                run_type=run_type,
                item_id=wanted,
                is_pair=bool(config.item_names),
                outputs=workspace_outputs(config, self._catalog).outputs,
                # Without declarations nothing is read that prefills an answer.
                content=await ItemTextReader(self._db).answering(
                    config, row.dataset_version_id, wanted, {}
                ),
            )

    def _check(
        self, question: _Question, body: AnnotationWriteRequest, action: WriteAction
    ) -> CheckedAnswer:
        """Compare the answer with the settings and the texts the caller sees; it can be slow."""
        content = question.content
        fields = item_fields(content.columns, content.values)
        item = answered_item(fields, is_pair=question.is_pair)
        sent = [
            SentOutput(each.output_type, each.value, each.bypassed, each.bypass_reason)
            for each in body.outputs
        ]
        rules = answer_rules(question.outputs, self._catalog.types, self._catalog.settings)
        return check_answer(sent, rules, item, draft=action == "draft")

    async def _write(
        self,
        grant: AccessGrant,
        question: _Question,
        payload: dict[str, Any],
        revision: AnswerRevision,
        body: AnnotationWriteRequest,
        action: WriteAction,
    ) -> _Kept:
        """Lock, look again and write, in one transaction.

        It has ended when this returns: committed, or rolled back when the same was stored.
        """
        member = await self._writes.touch_membership(
            question.task_id, grant.principal.user_id, "annotator", self._clock()
        )
        if member is None:
            raise NotFoundError
        # The clock is read once these are locked too, so a role that ends meanwhile is dated
        # after this submission, and one that ended before it is dated before.
        others = await TaskMembershipRepository(self._db).other_roles(
            question.task_id, grant.principal.user_id, for_update=True
        )
        now = self._clock()
        slot = await self._writes.lock_slot(
            question.task_id, question.run_id, question.item_id, member
        )
        if slot is None or revision.assignment_id != slot.id:
            raise NotFoundError
        record = await AnnotationWorkRepository(self._db).current_record(
            slot.task_id, slot.run_id, slot.id, member
        )
        lock = await self._lock_of(question, slot, record, others)
        status = _WANTED[action]
        if record is not None and (record.status, record.answer_payload) == (status, payload):
            await self._db.rollback()
            return _Kept(slot, record, is_change=False)
        if lock is not None:
            raise LOCK_REFUSALS[lock]
        if action == "draft" and record is not None and record.status == "submitted":
            raise AnnotationAlreadySubmittedError
        if not _is_current(revision, record):
            raise AnnotationVersionConflictError
        written = await self._writes.write_record(slot, record, RecordValues(payload, status, now))
        await self._remember(grant, slot, written, body, now)
        changed = record is not None and record.submitted_at is not None
        if action == "submission" and not changed:
            run = RunningRun(slot.run_id, question.run_type)
            await self._reviews.unit_submitted(slot.task_id, run, slot.id)
        await self._db.commit()
        return _Kept(slot, written, is_change=changed)

    async def _lock_of(
        self,
        question: _Question,
        slot: LockedSlot,
        record: AnnotationRecordRow | None,
        others: Sequence[OtherRole],
    ) -> AnswerLock | None:
        """Return why the locked slot takes no answer.

        Raises:
            NotFoundError: The slot was excluded, or its stage shows another run by now.
        """
        standing = await self._writes.standing(slot)
        cycle = await TrialRoundRepository(self._db).current_cycle(slot.task_id)
        if standing.is_excluded or _shown_run(cycle, question.run_type) != slot.run_id:
            raise NotFoundError
        running = running_run(as_task_status(standing.task_status), cycle)
        submitted = record is not None and record.status == "submitted"
        return await self._locks.reason(
            self._db,
            LockTarget(
                assignment_id=slot.id,
                run_type=question.run_type,
                is_running=running is not None and running.id == slot.run_id,
                is_submitted=submitted,
                is_final_by_role=record is not None and final_by_role(others, record.submitted_at),
            ),
        )

    async def _remember(
        self,
        grant: AccessGrant,
        slot: LockedSlot,
        record: AnnotationRecordRow,
        body: AnnotationWriteRequest,
        now: datetime,
    ) -> None:
        """Append the event of a write; a submission has the whole answer with it."""
        submitted = record.status == "submitted"
        event = HistoryItem(
            assignment_id=slot.id,
            action="submitted" if submitted else "draft_saved",
            output_key=None,
            reason="",
            answer_changed=True,
            snapshot=record.answer_payload if submitted else None,
            source_id=record.id,
        )
        await record_history(
            self._db,
            HistoryWrite(
                task_id=slot.task_id,
                actor_membership_id=slot.membership_id,
                actor_task_role="annotator",
                account_session_id=grant.principal.session_id,
                at=now,
                timing=work_timing(body.started_at, body.lead_time_ms, now),
                items=(event,),
            ),
            types=self._catalog.types,
            settings=self._catalog.settings,
        )

    async def _following(
        self, question: _Question, slot: LockedSlot, action: WriteAction
    ) -> uuid.UUID | None:
        """Return the next item that is not submitted, as committed by now; no lock is held.

        When this fails the answer is stored all the same. The caller is told that it is not
        certain, and the same content sent again finds it stored, looks once more and tells that
        everything is submitted.
        """
        if action == "draft":
            return None
        share = ShareKey(slot.membership_id, slot.run_id)
        return await self._next.next_unsubmitted(share, question.item_id)

    async def _tell(self, slot: LockedSlot) -> None:
        """Tell that everything is submitted; the answer is stored whatever becomes of it."""
        try:
            await self._all_submitted(slot.task_id, slot.run_id, slot.membership_id)
        except Exception:
            _log.exception(
                "telling that everything is submitted failed: task=%s run=%s",
                slot.task_id,
                slot.run_id,
            )


def get_annotation_write_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> AnnotationWriteService:
    """FastAPI dependency: an ``AnnotationWriteService`` over the request's session."""
    return AnnotationWriteService(db, catalog=WorkspaceCatalog(types, settings))
