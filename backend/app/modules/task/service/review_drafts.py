"""Saving a reviewer's decisions before they are sent (spec 04-02 §決策草稿; design D2, D3).

One save goes this way. First everything that can refuse it is decided in a snapshot that only
reads. Whoever is refused has not waited for anybody then, so not even the time tells him that
somebody is at work on the unit. Only somebody who could review it a moment ago goes on: in a
transaction of its own the unit is locked, by its first statement, because SQLite cannot turn a
read into a write; the same questions are asked again; and his draft is written.

- The slot is not locked, so an annotator who submits never waits for a reviewer. A decision may
  therefore be saved on an answer that has just changed; its mark is another one then, and it is
  not given back.
- The same content is the first result again and writes nothing, so a lost response can be sent
  once more. Any other content needs the revision of the draft that is there.
- Nobody else may learn of it: no last activity, no history and no audit record is written.
"""

import uuid
from collections.abc import Sequence
from typing import Annotated, Literal

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.decision_payload import NO_DRAFT, DraftDecision, build, draft_revision
from app.modules.task.errors import ReviewDraftConflictError, ReviewUnitNotReviewableError
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    DraftRow,
    ReviewDraftRepository,
)
from app.modules.task.schemas.review_workspace import (
    ReviewDecisionRequest,
    ReviewDraftRequest,
    ReviewDraftSavedData,
)
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.review_facts import lock_unit
from app.modules.task.service.review_viewer import LocatedUnit, ReviewViewerReader
from app.modules.task.work_states import RunType

__all__ = ["DecisionsError", "ReviewDraftService", "get_review_draft_service"]


class DecisionsError(ValueError):
    """Some decisions are about no output type of the task, or two are about one.

    Attributes:
        problems: The place of each such decision, from 0, and what is wrong with it. It holds
            nothing that was sent.
    """

    def __init__(self, problems: Sequence[tuple[int, Literal["unknown_option", "duplicate"]]]):
        super().__init__("some decisions do not fit the task")
        self.problems = tuple(problems)


def _checked(sent: Sequence[ReviewDecisionRequest], outputs: Sequence[str]) -> list[DraftDecision]:
    """Return the decisions in the order of the settings.

    Raises:
        DecisionsError: One is about an output type the task does not have, or two are about one.
    """
    problems: list[tuple[int, Literal["unknown_option", "duplicate"]]] = []
    known: dict[str, DraftDecision] = {}
    for place, each in enumerate(sent):
        if each.output_type not in outputs:
            problems.append((place, "unknown_option"))
        elif each.output_type in known:
            problems.append((place, "duplicate"))
        else:
            known[each.output_type] = DraftDecision(
                output_key=each.output_type,
                decision=each.decision,
                reason=each.reason,
                edited=each.edited,
                answer_mark=each.answer_mark,
            )
    if problems:
        raise DecisionsError(problems)
    return [known[key] for key in outputs if key in known]


def _revision(draft: DraftRow | None) -> str:
    return NO_DRAFT if draft is None else draft_revision(draft.id, draft.version)


class ReviewDraftService:
    """Saves the decisions of one granted reviewer; owns the transaction.

    Args:
        db: The request's session.
        clock: The current time.
    """

    def __init__(self, db: AsyncSession, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._clock = clock
        self._tasks = AnnotationTaskRepository(db)
        self._viewers = ReviewViewerReader(db)
        self._drafts = ReviewDraftRepository(db)

    async def save(
        self, grant: AccessGrant, run_type: RunType, unit_id: str, request: ReviewDraftRequest
    ) -> ReviewDraftSavedData:
        """Save all decisions on a unit, in the place of those saved before.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage the unit belongs to.
            unit_id: The unit, as it came.
            request: The decisions and the revision the caller has seen.

        Returns:
            The revision of what is stored now.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit; the two are never told apart.
            ReviewOwnItemPendingError: The caller still has to annotate the item himself.
            ReviewUnitNotReviewableError: The unit is not his to review now.
            DecisionsError: A decision is about no output type of the task, or two are about one.
            ReviewDraftConflictError: Other decisions were saved since the revision.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            wanted = uuid.UUID(unit_id)
        except ValueError:
            raise NotFoundError from None
        async with read_snapshot(self._db):
            row, _ = await self._reviewable(grant, run_type, wanted)
            outputs = [str(key) for key in row.settings["outputs"]]
        payload = build(_checked(request.decisions, outputs))
        try:
            await lock_unit(self._db, row.task_id, wanted)
            row, located = await self._reviewable(grant, run_type, wanted)
            reviewer = located.viewer.membership_id
            stored = await self._drafts.find(reviewer, wanted)
            if stored is not None and stored.decision_payload == payload:
                await self._db.rollback()
                return ReviewDraftSavedData(revision=_revision(stored))
            if request.revision != _revision(stored):
                raise ReviewDraftConflictError
            run_id = self._run(row, run_type)
            if stored is None:
                saved = await self._drafts.add(
                    reviewer, row.task_id, run_id, wanted, payload, self._clock()
                )
            else:
                saved = await self._drafts.update(reviewer, stored, payload, self._clock())
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        return ReviewDraftSavedData(revision=_revision(saved))

    async def _reviewable(
        self, grant: AccessGrant, run_type: RunType, unit_id: uuid.UUID
    ) -> tuple[AnnotationTaskRow, LocatedUnit]:
        """Return the task and the unit when the caller can review it, as they are now.

        Asked twice: before anything is locked, and again once the unit is.
        """
        row = await find_granted_task(self._tasks, grant)
        run_id = self._run(row, run_type)
        located = await self._viewers.locate(row, run_id, grant.principal.user_id, unit_id)
        if located.branch != "reviewable":
            raise ReviewUnitNotReviewableError
        return row, located

    @staticmethod
    def _run(row: AnnotationTaskRow, run_type: RunType) -> uuid.UUID:
        run_id = row.run_id(run_type)
        if run_id is None:
            raise NotFoundError
        return run_id


def get_review_draft_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewDraftService:
    """FastAPI dependency: a ``ReviewDraftService`` over the request's session."""
    return ReviewDraftService(db)
