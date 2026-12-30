"""What is in dispute in a unit, how it was ruled on and what was resolved of it.

annotation-arbitration D3, D10; final-exceptions E2, E4.

The one place that reads a review of somebody else to work out what is in dispute. Whoever calls has
decided that the reviewer may see it: before a ruling only who can rule (Hard Rule 6). Reading is
apart from working it out, because the largest answers take a while and that is done off the event
loop, without a transaction.
"""

import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_diff import Output
from app.modules.task.answer_settings import AnswerRules, answer_rules
from app.modules.task.dispute_items import Disputes, dispute_items
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.resolutions import ResolutionRepository, ResolutionRow
from app.modules.task.repository.review_revisions import ReviewRevisionRepository, SentRevision
from app.modules.task.repository.rulings import RulingRepository, VoteRow
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.reviewed_answer import (
    AnnotationRecordRow,
    reviewed_answer,
    reviewed_answers,
)
from app.modules.task.taken_answers import Resolved
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = ["DisputedUnit", "Standing", "UnitRulingReader", "UnitRulings"]


@dataclass(frozen=True, slots=True)
class DisputedUnit:
    """What was read of a unit in dispute, before anything is made of it.

    Attributes:
        assignment_id: The unit.
        annotator: The submitted answer, every output type.
        review: The last review.
        votes: The ruling, in the order of the items; none before there is one.
        resolutions: What the project leaders decided since, the oldest first.
        outputs: The output types of the task with their settings.
    """

    assignment_id: uuid.UUID
    annotator: Sequence[Output] = field(repr=False)
    review: SentRevision = field(repr=False)
    votes: Sequence[VoteRow] = field(repr=False)
    resolutions: Sequence[ResolutionRow] = field(repr=False)
    outputs: Sequence[WorkspaceOutput] = field(repr=False)


@dataclass(frozen=True, slots=True)
class Standing:
    """What holds for each item of a unit after some confirmation.

    Attributes:
        choices: What became of each item, in their order; ``neither`` while it is open.
        resolved: Which of them the project leaders decided, and the answers they wrote.
    """

    choices: tuple[ArbitrationChoice | ExceptionAction, ...]
    resolved: Resolved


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
        resolutions: What the project leaders decided since, the oldest first.
    """

    assignment_id: uuid.UUID
    review_id: uuid.UUID
    review_version: int
    annotator: Sequence[Output] = field(repr=False)
    disputes: Disputes = field(repr=False)
    votes: Sequence[VoteRow] = field(repr=False)
    rules: AnswerRules = field(repr=False)
    resolutions: Sequence[ResolutionRow] = field(default=(), repr=False)

    @property
    def revision(self) -> int:
        """How often the unit was resolved; 0 before the first time."""
        return max((each.batch_no for each in self.resolutions), default=0)

    def standing(self, until: int | None = None) -> Standing:
        """Return what holds for each item of a unit that was ruled on.

        Args:
            until: The confirmation after which it is looked at, from 0; ``None`` for now.
        """
        numbers = {vote.id: number for number, vote in enumerate(self.votes)}
        choices: list[ArbitrationChoice | ExceptionAction] = [vote.choice for vote in self.votes]
        resolved, customs = set[int](), dict[str, Output]()
        for each in self.resolutions:
            if until is not None and each.batch_no > until:
                continue
            number = numbers[each.vote_id]
            choices[number] = each.action
            resolved.add(number)
            if each.custom_answer is not None:
                kind = self.votes[number].output_key
                customs[kind] = {"kind": kind, **each.custom_answer, "bypass_reason": ""}
        return Standing(tuple(choices), Resolved(frozenset(resolved), customs))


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
        self._resolutions = ResolutionRepository(db)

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
        votes = await self._rulings.votes(assignment_id)
        return DisputedUnit(
            assignment_id,
            record.answer_payload["outputs"],
            await self._revisions.latest(assignment_id),
            votes,
            # Nothing can be resolved before there is a ruling.
            await self._resolutions.of_unit(assignment_id) if votes else (),
            workspace_outputs(frozen_settings(row), self._catalog).outputs,
        )

    async def read_disputes(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
    ) -> list[DisputedUnit]:
        """Read what is in dispute in some units, and nothing of what became of it.

        Args:
            row: The task as the caller sees it.
            run_id: The run of the units.
            assignment_ids: Units that were reviewed, at most a page of them.

        Raises:
            LookupError: A unit has no submitted annotation or no review; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        if not assignment_ids:
            return []
        outputs = workspace_outputs(frozen_settings(row), self._catalog).outputs
        answers = await reviewed_answers(self._db, run_id, assignment_ids)
        reviews = await self._revisions.latest_of(assignment_ids)
        return [
            DisputedUnit(each, answers[each]["outputs"], reviews[each], (), (), outputs)
            for each in assignment_ids
        ]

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
            resolutions=read.resolutions,
        )
