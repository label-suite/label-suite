"""Sending a review of one unit (spec 04-02 §送出審核與定稿; annotation-review-submission D1–D4).

The first review and a change of one's own go the same way. First everything that can refuse it is
decided in a snapshot that only reads: whoever is refused has not waited for anybody, so not even
the time tells him that somebody is at work on the unit. That he still has to annotate the item
himself comes before anything of the unit, and that it is not his before anything of the answer.
What becomes of the review is worked out off the event loop, without a transaction.

Then ``ClosingActionRunner`` locks the task and the write below locks the reviewer's membership and,
with ``lock_for_review``, the slot and the unit. The same questions are asked again there, the
answer in a statement of its own, because the annotator may have changed it while this waited.
From then on neither the run, the task nor a membership is locked, and nothing is assigned
(annotation-answer-lock, "how everybody locks").

- The same content again is the first result again and writes nothing, also when the unit is
  settled and the run is over by now. Any other content needs to have seen the last review.
- The annotator's record is not touched: he could tell from it when a review was sent.
- Where to go on is looked for after the commit, when no lock is held any more. When that fails the
  review is stored all the same, and sending it again finds it.
- When nothing waits for the reviewer any more, ``after_all_reviewed`` is told, last of all.
"""

import asyncio
import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Annotated, Literal

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.answer_check import SentOutput, answered_item
from app.modules.task.answer_revision import review_revision
from app.modules.task.answer_settings import answer_rules
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import (
    ReviewAnswerChangedError,
    ReviewInvalidError,
    ReviewSubmissionConflictError,
    ReviewUnitNotReviewableError,
)
from app.modules.task.history_types import HistoryItem, HistoryWrite
from app.modules.task.item_fields import item_fields
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    AnnotationWriteRepository,
    ReviewDraftRepository,
    ReviewUnitRow,
)
from app.modules.task.repository.review_revisions import ReviewRevisionRepository, RevisionValues
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.review_outcome import ReviewOutcome, SentDecision, review_outcome
from app.modules.task.schemas.review_submission import (
    ReviewActionableData,
    ReviewedOutputRequest,
    ReviewNextUnitData,
    ReviewSubmissionData,
    ReviewSubmissionRequest,
)
from app.modules.task.service.annotation_tasks import find_granted_task, frozen_settings
from app.modules.task.service.closing_actions import (
    ClosingActionRunner,
    get_closing_action_runner,
)
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.item_texts import AnsweringContent, ItemTextReader
from app.modules.task.service.review_events import AllReviewed, after_all_reviewed
from app.modules.task.service.review_facts import find_unit, lock_for_review
from app.modules.task.service.review_problems import review_problem_details
from app.modules.task.service.review_viewer import LocatedUnit, ReviewViewerReader
from app.modules.task.service.reviewed_answer import AnnotationRecordRow, reviewed_answer
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.work_states import RunType
from app.modules.task.work_timing import work_timing
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = ["ReviewOutputsError", "ReviewSubmissionService", "get_review_submission_service"]

_log = logging.getLogger(__name__)

type _Sent = Literal["finalized", "disputed"]


class ReviewOutputsError(ValueError):
    """The review does not have every output type of the task exactly once.

    Attributes:
        problems: The place of each one that is too many, from 0, or ``None`` for one that is
            missing, and what is wrong. It holds nothing that was sent.
    """

    def __init__(
        self,
        problems: Sequence[tuple[int | None, Literal["unknown_option", "duplicate", "required"]]],
    ):
        super().__init__("a review does not have every output type once")
        self.problems = tuple(problems)


@dataclass(frozen=True, slots=True)
class _Unit:
    """A unit that is the caller's, with the answer under review, as they are now."""

    row: AnnotationTaskRow
    run_id: uuid.UUID
    located: LocatedUnit
    record: AnnotationRecordRow = field(repr=False)


@dataclass(frozen=True, slots=True)
class _Question:
    """What a changed answer is checked by."""

    outputs: Sequence[WorkspaceOutput] = field(repr=False)
    is_pair: bool
    content: AnsweringContent = field(repr=False)


def _check_outputs(sent: Sequence[ReviewedOutputRequest], outputs: Sequence[str]) -> None:
    """Raise unless every output type of the task is there exactly once.

    Raises:
        ReviewOutputsError: One is missing, there twice or not one of the task.
    """
    problems: list[tuple[int | None, Literal["unknown_option", "duplicate", "required"]]] = []
    seen: set[str] = set()
    for place, each in enumerate(sent):
        if each.output_type not in outputs:
            problems.append((place, "unknown_option"))
        elif each.output_type in seen:
            problems.append((place, "duplicate"))
        seen.add(each.output_type)
    problems += [(None, "required") for key in outputs if key not in seen]
    if problems:
        raise ReviewOutputsError(problems)


def _state(unit: ReviewUnitRow) -> _Sent:
    """Return the state of a unit that was reviewed.

    Raises:
        RuntimeError: Nobody reviewed it; a review of it is stored all the same.
    """
    if unit.state == "pending":
        raise RuntimeError("a review unit with a review is pending")
    return unit.state


def _seen(request: ReviewSubmissionRequest, unit: ReviewUnitRow, after: int) -> bool:
    """Return whether the caller has seen the last review of the unit, or that there is none."""
    return request.review_revision == str(after) and unit.reviewed is (after > 0)


class ReviewSubmissionService:
    """Sends the reviews of one granted reviewer.

    Args:
        db: The request's session; written and committed by ``runner``.
        runner: Runs the write as a closing action, over the same session.
        catalog: The platform's output types and what each one declares.
        all_reviewed: What is told, at least once, that nothing waits for a reviewer any more.
    """

    def __init__(
        self,
        db: AsyncSession,
        runner: ClosingActionRunner,
        *,
        catalog: WorkspaceCatalog,
        all_reviewed: AllReviewed = after_all_reviewed,
    ) -> None:
        self._db = db
        self._runner = runner
        self._catalog = catalog
        self._all_reviewed = all_reviewed
        self._tasks = AnnotationTaskRepository(db)
        self._viewers = ReviewViewerReader(db)
        self._revisions = ReviewRevisionRepository(db)
        self._shares = ReviewerShareRepository(db)

    async def submit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str, request: ReviewSubmissionRequest
    ) -> ReviewSubmissionData:
        """Send the caller's whole review of a unit, or change the one sent before.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage the unit belongs to.
            unit_id: The unit, as it came.
            request: The review.

        Returns:
            The state of the unit now and where the caller can go on.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit; the two are never told apart.
            ReviewOwnItemPendingError: The caller still has to annotate the item himself.
            ReviewUnitNotReviewableError: The unit is not his to review now.
            ReviewOutputsError: The review does not have every output type exactly once.
            ReviewAnswerChangedError: The annotator submitted again since the caller read it.
            ReviewSubmissionConflictError: The caller has not seen the last review, the run is
                over or the database gave up on a concurrent write.
            ReviewInvalidError: A decision or an answer cannot be sent; it has everything that is
                wrong.
            Exception: Whatever the database raises, after a rollback, unchanged. When that is
                after the commit, the review is stored.
        """
        try:
            wanted = uuid.UUID(unit_id)
        except ValueError:
            raise NotFoundError from None
        async with read_snapshot(self._db):
            found = await self._own_unit(grant, run_type, wanted, request)
            question = await self._question(found)
            last = await self._revisions.latest_own(wanted, grant.principal.user_id)
        outcome = await asyncio.to_thread(self._outcome, request, found, question)
        if last is not None and last.decision_payload == outcome.payload:
            state = _state(found.located.unit)
        else:
            after = 0 if last is None else last.version
            self._check_open(found, request, after)
            if outcome.problems:
                raise ReviewInvalidError(errors=review_problem_details(outcome.problems))
            state = await self._send(grant, run_type, wanted, request, found, outcome)
        actionable = await self._actionable(found)
        if actionable.count == 0 and not actionable.has_blocked:
            await self._tell(found)
        return ReviewSubmissionData(state=state, actionable=actionable)

    async def _own_unit(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: uuid.UUID,
        request: ReviewSubmissionRequest,
    ) -> _Unit:
        """Return the caller's unit and the answer he decided on, as they are now.

        Asked twice: before anything is locked, and again once the unit is.
        """
        row = await find_granted_task(self._tasks, grant)
        run_id = row.run_id(run_type)
        if run_id is None:
            raise NotFoundError
        located = await self._viewers.locate(row, run_id, grant.principal.user_id, unit_id)
        viewer = located.viewer
        if not viewer.on_roster or (located.unit.reviewer_membership_id != viewer.membership_id):
            raise ReviewUnitNotReviewableError
        _check_outputs(request.outputs, [str(key) for key in row.settings["outputs"]])
        record = await reviewed_answer(self._db, run_id, unit_id)
        if request.answer_revision != review_revision(unit_id, record.id, record.version):
            raise ReviewAnswerChangedError
        return _Unit(row, run_id, located, record)

    @staticmethod
    def _check_open(found: _Unit, request: ReviewSubmissionRequest, after: int) -> None:
        """Raise unless another review of the unit can be sent by somebody who has seen the last.

        Raises:
            ReviewSubmissionConflictError: There is a review he has not seen.
            ReviewUnitNotReviewableError: The unit is settled.
        """
        if not _seen(request, found.located.unit, after):
            raise ReviewSubmissionConflictError
        if found.located.branch not in ("reviewable", "own_dispute"):
            raise ReviewUnitNotReviewableError

    async def _question(self, found: _Unit) -> _Question:
        """Read what a changed answer is checked by; neither can change any more."""
        config = frozen_settings(found.row)
        return _Question(
            outputs=workspace_outputs(config, self._catalog).outputs,
            is_pair=bool(config.item_names),
            # Without declarations nothing is read that prefills an answer.
            content=await ItemTextReader(self._db).answering(
                config, found.row.dataset_version_id, found.located.unit.dataset_item_id, {}
            ),
        )

    def _outcome(
        self, request: ReviewSubmissionRequest, found: _Unit, question: _Question
    ) -> ReviewOutcome:
        """Work out what becomes of the review; it can be slow."""
        fields = item_fields(question.content.columns, question.content.values)
        return review_outcome(
            [
                SentDecision(
                    each.decision,
                    each.reason,
                    SentOutput(each.output_type, each.value, each.bypassed, each.bypass_reason),
                )
                for each in request.outputs
            ],
            found.record.answer_payload["outputs"],
            answer_rules(question.outputs, self._catalog.types, self._catalog.settings),
            answered_item(fields, is_pair=question.is_pair),
        )

    async def _send(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: uuid.UUID,
        request: ReviewSubmissionRequest,
        found: _Unit,
        outcome: ReviewOutcome,
    ) -> _Sent:
        """Store the review as a closing action; the round may end with it, which nobody is told."""

        async def write(locked: LockedRun) -> _Sent:
            return await self._write(locked, grant, run_type, unit_id, request, outcome)

        async def replay(_membership_id: uuid.UUID) -> Replayed[_Sent] | None:
            """Answer the second of two windows that sent the same at the same time."""
            last = await self._revisions.latest_own(unit_id, grant.principal.user_id)
            if last is None or last.decision_payload != outcome.payload:
                return None
            unit = await find_unit(self._db, found.row.task_id, unit_id)
            return None if unit is None else Replayed(_state(unit))

        action = ClosingAction(
            task_id=found.row.task_id,
            run_id=found.run_id,
            principal=grant.principal,
            task_role="reviewer",
            stale=ReviewSubmissionConflictError,
        )
        state = await self._runner.run(action, write, replay=replay)
        _log.info(
            "review sent: task=%s run=%s unit=%s state=%s",
            found.row.task_id,
            found.run_id,
            unit_id,
            state,
        )
        return state

    async def _write(
        self,
        locked: LockedRun,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: uuid.UUID,
        request: ReviewSubmissionRequest,
        outcome: ReviewOutcome,
    ) -> _Sent:
        """Lock, look again and write; the runner commits."""
        member = await AnnotationWriteRepository(self._db).touch_membership(
            locked.task_id, grant.principal.user_id, "reviewer", locked.now
        )
        if member != locked.membership_id:
            raise NotFoundError
        if await lock_for_review(self._db, locked.task_id, unit_id) is None:
            raise NotFoundError
        found = await self._own_unit(grant, run_type, unit_id, request)
        last = await self._revisions.latest_own(unit_id, grant.principal.user_id)
        after = 0 if last is None else last.version
        self._check_open(found, request, after)
        revision_id = await self._revisions.record(
            locked,
            unit_id,
            RevisionValues(
                after=after,
                answer_version=found.record.version,
                payload=outcome.payload,
                dispute_count=outcome.dispute_count,
                settled=outcome.settled,
            ),
        )
        await ReviewDraftRepository(self._db).invalidate(member, [unit_id], locked.now)
        await record_history(
            self._db,
            HistoryWrite(
                task_id=locked.task_id,
                actor_membership_id=member,
                actor_task_role="reviewer",
                account_session_id=grant.principal.session_id,
                at=locked.now,
                timing=work_timing(request.started_at, request.lead_time_ms, locked.now),
                items=tuple(
                    HistoryItem(
                        assignment_id=unit_id,
                        action=each.action,
                        output_key=each.output_key,
                        reason=each.reason,
                        answer_changed=each.answer_changed,
                        snapshot=outcome.snapshot if each.answer_changed else None,
                        source_id=revision_id,
                    )
                    for each in outcome.events
                ),
            ),
            types=self._catalog.types,
            settings=self._catalog.settings,
        )
        return "finalized" if outcome.settled else "disputed"

    async def _actionable(self, found: _Unit) -> ReviewActionableData:
        """Return where the reviewer can go on, as committed by now."""
        viewer = found.located.viewer
        async with read_snapshot(self._db):
            left = await self._shares.remaining(viewer, found.run_id)
            following = await self._shares.next_actionable(viewer, found.row.task_id, found.run_id)
        return ReviewActionableData(
            count=left.count,
            has_blocked=left.has_blocked,
            next=None
            if following is None
            else ReviewNextUnitData(
                unit_id=following.assignment_id,
                dataset_item_id=following.dataset_item_id,
                annotator_id=following.annotator_membership_id,
            ),
        )

    async def _tell(self, found: _Unit) -> None:
        """Tell that nothing is left; the review is stored whatever becomes of it."""
        try:
            await self._all_reviewed(
                found.row.task_id, found.run_id, found.located.viewer.membership_id
            )
        except Exception:
            _log.exception(
                "telling that everything is reviewed failed: task=%s run=%s",
                found.row.task_id,
                found.run_id,
            )


def get_review_submission_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    runner: Annotated[ClosingActionRunner, Depends(get_closing_action_runner)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ReviewSubmissionService:
    """FastAPI dependency: a ``ReviewSubmissionService`` over the request's session."""
    return ReviewSubmissionService(db, runner, catalog=WorkspaceCatalog(types, settings))
