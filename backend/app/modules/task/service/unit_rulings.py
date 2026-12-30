"""What is in dispute in a unit and how it was ruled on (annotation-arbitration D3, D10).

The one place that reads a review of somebody else to work out what is in dispute. Whoever calls has
decided that the reviewer may see it: before a ruling only who can rule (Hard Rule 6). Reading is
apart from working it out, because the largest answers take a while and that is done off the event
loop, without a transaction.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_diff import Output
from app.modules.task.answer_settings import AnswerRules, answer_rules
from app.modules.task.dispute_items import Disputes, dispute_items
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.review_revisions import ReviewRevisionRepository, SentRevision
from app.modules.task.repository.rulings import RulingRepository, VoteRow
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.reviewed_answer import AnnotationRecordRow, reviewed_answer
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = ["DisputedUnit", "UnitRulingReader", "UnitRulings"]


@dataclass(frozen=True, slots=True)
class DisputedUnit:
    """What was read of a unit in dispute, before anything is made of it.

    Attributes:
        assignment_id: The unit.
        annotator: The submitted answer, every output type.
        review: The last review.
        votes: The ruling, in the order of the items; none before there is one.
        outputs: The output types of the task with their settings.
    """

    assignment_id: uuid.UUID
    annotator: Sequence[Output] = field(repr=False)
    review: SentRevision = field(repr=False)
    votes: Sequence[VoteRow] = field(repr=False)
    outputs: Sequence[WorkspaceOutput] = field(repr=False)


@dataclass(frozen=True, slots=True)
class UnitRulings:
    """A unit in dispute, item by item.

    Attributes:
        assignment_id: The unit.
        review_id: The last review, which the items come from.
        review_version: Which review of the unit that is.
        annotator: The submitted answer, every output type.
        disputes: What is in dispute.
        votes: How each item was ruled on, in the same order; none before there is a ruling.
        rules: What the settings ask of an answer.
    """

    assignment_id: uuid.UUID
    review_id: uuid.UUID
    review_version: int
    annotator: Sequence[Output] = field(repr=False)
    disputes: Disputes = field(repr=False)
    votes: Sequence[VoteRow] = field(repr=False)
    rules: AnswerRules = field(repr=False)


class UnitRulingReader:
    """Reads what is in dispute in one unit; only reads, in the caller's snapshot.

    Args:
        db: The caller's session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._revisions = ReviewRevisionRepository(db)
        self._rulings = RulingRepository(db)

    async def read(
        self,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        assignment_id: uuid.UUID,
        record: AnnotationRecordRow | None = None,
    ) -> DisputedUnit:
        """Read a unit that was reviewed and what became of it.

        Args:
            row: The task as the reviewer sees it.
            run_id: The unit's run.
            assignment_id: The unit.
            record: Its submitted annotation, when the caller has read it in the same snapshot.

        Raises:
            LookupError: The unit has no submitted annotation; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        if record is None:
            record = await reviewed_answer(self._db, run_id, assignment_id)
        return DisputedUnit(
            assignment_id,
            record.answer_payload["outputs"],
            await self._revisions.latest(assignment_id),
            await self._rulings.votes(assignment_id),
            workspace_outputs(frozen_settings(row), self._catalog).outputs,
        )

    def worked_out(self, read: DisputedUnit) -> UnitRulings:
        """Return what is in dispute; it can be slow and is not for the event loop."""
        rules = answer_rules(read.outputs, self._catalog.types, self._catalog.settings)
        return UnitRulings(
            assignment_id=read.assignment_id,
            review_id=read.review.id,
            review_version=read.review.version,
            annotator=read.annotator,
            disputes=dispute_items(read.annotator, read.review.decision_payload["outputs"], rules),
            votes=read.votes,
            rules=rules,
        )
