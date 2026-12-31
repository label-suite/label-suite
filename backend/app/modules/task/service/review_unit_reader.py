"""One review unit in full, as a reviewer may see it (spec 04-02; annotation-review-unit D6, D10).

The question and the submitted annotation are there for everybody who may open the unit. The marks
to decide with and the reviewer's own draft are only there when he can review it now, the entities
to choose from also when he can change the review he sent, and otherwise none is even looked for.
What was sent of a review comes from ``sent_review`` alone, and what is in dispute or became of it
from ``unit_rulings``: both sides are only read for who can rule on the unit now, and once somebody
has ruled everybody who opens it is told what came of each item. The declared entities are only read
when the task marks no entities itself: there they are the answer under review. The settings of an
output type decide all of it, never its name (Hard Rule 5).
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_check import answered_item
from app.modules.task.answer_diff import answer_mark
from app.modules.task.answer_revision import review_revision
from app.modules.task.decision_payload import (
    NO_DRAFT,
    RestoredDecisions,
    draft_revision,
    restorable,
)
from app.modules.task.item_fields import ItemField, item_fields
from app.modules.task.item_turns import turn_places
from app.modules.task.repository import AnnotationTaskRow, DraftRow, ReviewDraftRepository
from app.modules.task.repository.arbitration_rules import had_part
from app.modules.task.review_branch import UnitBranch
from app.modules.task.review_entities import (
    declared_names,
    relation_ends,
    selectable_entities,
    shown_ends,
)
from app.modules.task.schemas.review_workspace import (
    ReviewDecisionData,
    ReviewDraftData,
    ReviewedAnswerData,
    ReviewedOutputData,
    ReviewWorkspaceUnitContentData,
    RuledByRole,
)
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.item_texts import (
    AnsweringContent,
    ItemTextReader,
    StoredPrefillError,
    prefills_of,
)
from app.modules.task.service.review_viewer import LocatedUnit
from app.modules.task.service.reviewed_answer import AnnotationRecordRow, reviewed_answer
from app.modules.task.service.ruling_data import arbitration_data, ruling_data, ruling_role
from app.modules.task.service.sent_review import SentReview, SentReviewReader
from app.modules.task.service.unit_rulings import DisputedUnit, UnitRulingReader
from app.modules.task.service.workspace_parts import field_data
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = ["ReviewUnitReader"]

_log = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class _Read:
    """What was read of a unit, before anything is made of it.

    Attributes:
        located: The unit and what the reviewer can do with it.
        record: The submitted annotation.
        content: The question, with what prefilled the answers to ``linking``.
        declared: The values of the declared columns, one for each of ``linking`` that has one.
        linking: The output types that connect entities the task does not mark; none unless the
            unit can be reviewed or its review changed.
        is_pair: Whether the input is a pair.
        draft: The reviewer's decisions, when he can review the unit and has saved any.
        sent: What he may know of the reviews that were sent.
        disputed: What is in dispute, when he can rule on it or somebody has.
        had_part: Whether he reviewed the unit or ruled on it, once somebody has.
    """

    located: LocatedUnit
    record: AnnotationRecordRow = field(repr=False)
    content: AnsweringContent = field(repr=False)
    declared: Sequence[object] = field(repr=False)
    linking: Sequence[WorkspaceOutput] = field(repr=False)
    is_pair: bool
    draft: DraftRow | None = field(repr=False)
    sent: SentReview = field(repr=False)
    disputed: DisputedUnit | None = field(repr=False)
    had_part: bool

    @property
    def ruled_as(self) -> RuledByRole | None:
        """In which part somebody ruled on the unit, settled or not; ``None`` while nobody has."""
        votes = self.sent.votes or (() if self.disputed is None else self.disputed.votes)
        return ruling_role(votes[0].ruled_as) if votes else None


def _linking(outputs: Sequence[WorkspaceOutput]) -> list[WorkspaceOutput]:
    """Return the output types whose entities come from one the task does not have."""
    chosen = {each.entry.key for each in outputs}
    return [
        each
        for each in outputs
        if each.entry.entity_source is not None
        and each.entry.entity_source.output_type not in chosen
    ]


class ReviewUnitReader:
    """Reads one unit; only reads, in the caller's snapshot until it says otherwise.

    Args:
        db: The caller's session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._texts = ItemTextReader(db)
        self._drafts = ReviewDraftRepository(db)
        self._sent = SentReviewReader(db)
        self._rulings = UnitRulingReader(db, catalog=catalog)

    async def read_unit(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, located: LocatedUnit
    ) -> _Read:
        """Read everything of a unit from the caller's snapshot.

        Args:
            row: The task as the reviewer sees it.
            run_id: The unit's run.
            located: The unit.

        Raises:
            LookupError: The unit has no submitted annotation; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        config = frozen_settings(row)
        unit_id, item_id = located.unit.assignment_id, located.unit.dataset_item_id
        is_open = located.branch == "reviewable"
        record = await reviewed_answer(self._db, run_id, unit_id)
        can_change = located.branch == "own_dispute" and not located.unit.ruled
        can_choose = is_open or can_change
        outputs = workspace_outputs(config, self._catalog).outputs if can_choose else ()
        linking = _linking(outputs)
        content = await self._texts.answering(
            config,
            row.dataset_version_id,
            item_id,
            {each.entry.key: each.entry for each in linking},
            self._catalog.unplaced_spans(),
        )
        sources = {
            each.entry.entity_source.output_type
            for each in linking
            if each.entry.entity_source is not None
        }
        declared = [
            await self._texts.declared_values(config, row.dataset_version_id, item_id, source)
            for source in sorted(sources)
        ]
        draft = None
        if is_open:
            draft = await self._drafts.find(located.viewer.membership_id, unit_id)
        sent = await self._sent.read_sent(row, located)
        was_ruled = located.unit.ruled and located.unit.state == "disputed"
        disputed = None
        if was_ruled or located.branch == "arbitration":
            disputed = await self._rulings.read(row, run_id, unit_id, record)
        return _Read(
            located=located,
            record=record,
            content=content,
            declared=declared,
            linking=linking,
            is_pair=bool(config.item_names),
            draft=draft,
            sent=sent,
            disputed=disputed,
            had_part=was_ruled and await had_part(self._db, located.viewer, unit_id),
        )

    async def told(self, row: AnnotationTaskRow, read: _Read) -> ReviewWorkspaceUnitContentData:
        """Return the response of what was read; it takes a while for a large item.

        Raises:
            RuntimeError: The item's stored content is broken; the message names none of it.
        """
        try:
            return await asyncio.to_thread(self._response, read)
        except StoredPrefillError:
            _log.error(
                "stored content differs from its import: task=%s datasetVersion=%s",
                row.task_id,
                row.dataset_version_id,
            )
            raise RuntimeError("stored content differs from its import") from None

    def _response(self, read: _Read) -> ReviewWorkspaceUnitContentData:
        unit, record, forms = read.located.unit, read.record, self._catalog.types.answer_format
        fields = item_fields(read.content.columns, read.content.values)
        outputs = record.answer_payload["outputs"]
        is_open = read.located.branch == "reviewable"
        marks = (
            {each["kind"]: answer_mark(each, forms(each["kind"])) for each in outputs}
            if is_open
            else {}
        )
        disputed = None if read.disputed is None else self._rulings.worked_out(read.disputed)
        can_rule = read.located.branch == "arbitration"
        return ReviewWorkspaceUnitContentData(
            unit_id=unit.assignment_id,
            dataset_item_id=unit.dataset_item_id,
            state=unit.state,
            # A unit that is there never lands in the branch of an empty one.
            branch=cast(UnitBranch, read.located.branch),
            fields=field_data(fields),
            answer=ReviewedAnswerData(
                revision=review_revision(unit.assignment_id, record.id, record.version),
                outputs=[
                    ReviewedOutputData(
                        output_type=each["kind"],
                        value=each["value"],
                        bypassed=each["bypassed"],
                        bypass_reason=each["bypass_reason"],
                        answer_mark=marks.get(each["kind"]),
                    )
                    for each in outputs
                ],
            ),
            entities=self._entities(read, fields, outputs) if read.linking else [],
            draft=_draft_data(read.draft, marks) if is_open else None,
            review_revision=str(disputed.review_version)
            if disputed is not None and can_rule
            else read.sent.revision,
            review=read.sent.review,
            route=read.sent.route,
            ruled_as=read.ruled_as,
            final_card=read.sent.final_card(forms, outputs),
            arbitration=arbitration_data(disputed) if disputed is not None and can_rule else None,
            ruling=ruling_data(disputed, sees_all=read.had_part)
            if disputed is not None and not can_rule
            else None,
        )

    def _entities(
        self, read: _Read, fields: Sequence[ItemField], outputs: Sequence[Mapping[str, object]]
    ) -> list[Any]:
        """Return the entities a correction can choose from."""
        item = answered_item(fields, is_pair=read.is_pair)
        turns = turn_places(next((e.turns for e in fields if e.turns is not None), ()))
        keys = {each.entry.key for each in read.linking}
        shown = [
            end
            for prefill in prefills_of(read.content, fields)
            if prefill.output_type in keys and prefill.shape == "triples"
            for end in shown_ends(prefill.value, item)
        ]
        submitted = [
            end
            for each in outputs
            if each["kind"] in keys
            for end in relation_ends(cast("Mapping[str, object] | None", each["value"]))
        ]
        declared = [
            named for value in read.declared for named in declared_names(value, item, turns)
        ]
        return list(selectable_entities(shown, submitted, declared, item))


def _draft_data(draft: DraftRow | None, marks: Mapping[str, str]) -> ReviewDraftData:
    """Return the decisions that still hold; without a draft there are none and a revision."""
    restored = (
        RestoredDecisions((), 0) if draft is None else restorable(draft.decision_payload, marks)
    )
    return ReviewDraftData(
        revision=NO_DRAFT if draft is None else draft_revision(draft.id, draft.version),
        decisions=[
            ReviewDecisionData(
                output_type=each.output_key,
                decision=each.decision,
                reason=each.reason,
                edited=each.edited,
            )
            for each in restored.decisions
        ],
        outdated_count=restored.outdated_count,
    )
