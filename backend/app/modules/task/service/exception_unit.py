"""The review unit of an exception: what was decided so far and what can be decided now.

Showing an item and resolving it work it out here, so that a project leader is offered exactly what
is taken from him (final-exceptions E5, E8). Reading is apart from working it out: the largest
answers take a while, and that is done off the event loop. The settings of an output type decide all
of it and never its name (Hard Rule 5). Whoever calls has decided that he may see it.
"""

import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_check import AnsweredItem, answered_item
from app.modules.task.answer_diff import Mark
from app.modules.task.answer_values import position
from app.modules.task.dispute_items import DisputeItem
from app.modules.task.final_answer import settled_entities
from app.modules.task.item_fields import ItemField, item_fields
from app.modules.task.output_settings_rules import OutputSettingsEntry
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.exceptions import LocatedException
from app.modules.task.review_entities import shown_ends
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.item_texts import (
    AnsweringContent,
    ItemTextReader,
    StoredPrefillError,
    prefills_of,
)
from app.modules.task.service.unit_rulings import DisputedUnit, UnitRulingReader, UnitRulings
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["CustomRefusal", "ExceptionUnit", "ExceptionUnitReader", "ReadUnit"]

_log = logging.getLogger(__name__)

type CustomRefusal = Literal["dry_run", "excluded"]
"""Why no answer of his own is taken: it is a dry run, or an item of the type was left out."""


@dataclass(frozen=True, slots=True)
class ReadUnit:
    """What was read of the unit of an exception, before anything is made of it.

    Attributes:
        task_id: The task, for the log.
        disputed: Both answers, the ruling and what was resolved.
        number: Which item of the unit is opened, from 0.
        content: The question, with what the dataset has for ``linking``.
        linking: The output type of the item, when its relations take their entities from an output
            type the task does not have.
        is_pair: Whether the input is a pair.
    """

    task_id: uuid.UUID
    disputed: DisputedUnit
    number: int
    content: AnsweringContent = field(repr=False)
    linking: str | None
    is_pair: bool


@dataclass(frozen=True, slots=True)
class ExceptionUnit:
    """The unit, item by item, with one of them opened.

    Attributes:
        rulings: What is in dispute and what became of it.
        number: Which item is opened, from 0.
        fields: The question.
        item: The question as an answer is compared with it.
        shown_entities: What the annotator saw as entities, when the task marks none itself.
    """

    rulings: UnitRulings
    number: int
    fields: Sequence[ItemField] = field(repr=False)
    item: AnsweredItem
    shown_entities: tuple[Mark, ...] = field(repr=False)

    @property
    def opened(self) -> DisputeItem:
        """The item that is opened."""
        return self.rulings.disputes.items[self.number]

    @property
    def takes_entities(self) -> bool:
        """Whether an answer to its output type connects entities."""
        own = self.rulings.rules.outputs[self.opened.output_type]
        return own.answer.presentation == "relations"

    def of_opened_type(self) -> list[int]:
        """Return the numbers of every item of the opened one's output type."""
        kind = self.opened.output_type
        items = self.rulings.disputes.items
        return [number for number, item in enumerate(items) if item.output_type == kind]

    def custom_refusal(self, run_type: RunType, until: int | None = None) -> CustomRefusal | None:
        """Return why no answer of his own is taken, ``None`` when one is.

        Args:
            run_type: The stage.
            until: The confirmation after which it is looked at, from 0; ``None`` for now.
        """
        if run_type == "dry_run":
            return "dry_run"
        choices = self.rulings.standing(until).choices
        left_out = any(choices[number] == "exclude" for number in self.of_opened_type())
        return "excluded" if left_out else None

    def connectable(self, until: int | None = None) -> tuple[Mark, ...] | None:
        """Return the entities an answer of his own can connect.

        Args:
            until: The confirmation after which it is looked at, from 0; ``None`` for now.

        Returns:
            Those that were settled then or, when the task marks none itself, those the dataset has.
            ``None`` when the output type of the item connects no entities.
        """
        if not self.takes_entities:
            return None
        unit, then = self.rulings, self.rulings.standing(until)
        found = settled_entities(
            self.opened.output_type,
            unit.annotator,
            unit.disputes,
            then.choices,
            unit.rules,
            then.resolved,
        )
        return self.shown_entities if found is None else found


def _shown_entities(
    content: AnsweringContent, fields: Sequence[ItemField], item: AnsweredItem, key: str
) -> tuple[Mark, ...]:
    """Return what the annotator saw as entities, each place once; a name without one is none."""
    found: dict[object, Mark] = {}
    for prefill in prefills_of(content, fields):
        if prefill.output_type == key and prefill.shape == "triples":
            for end in shown_ends(prefill.value, item):
                place = position(end)
                if place is not None:
                    found.setdefault(place, end)
    return tuple(found.values())


class ExceptionUnitReader:
    """Reads the unit of an exception; only reads, in the caller's snapshot.

    Args:
        db: The caller's session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._catalog = catalog
        self._texts = ItemTextReader(db)
        self._units = UnitRulingReader(db, catalog=catalog)

    async def read_rulings(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, assignment_id: uuid.UUID
    ) -> DisputedUnit:
        """Read only what was decided, to look again at a unit that was read before.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        return await self._units.read(row, run_id, assignment_id)

    async def read(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, located: LocatedException
    ) -> ReadUnit:
        """Read the unit of an exception and its question.

        Raises:
            LookupError: The unit has no submitted annotation; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        disputed = await self.read_rulings(row, run_id, located.assignment_id)
        number, config = located.item_no - 1, frozen_settings(row)
        linking = self._linking(disputed, disputed.votes[number].output_key)
        content = await self._texts.answering(
            config,
            row.dataset_version_id,
            located.dataset_item_id,
            {} if linking is None else {linking.key: linking},
            self._catalog.unplaced_spans(),
        )
        return ReadUnit(
            task_id=row.task_id,
            disputed=disputed,
            number=number,
            content=content,
            linking=None if linking is None else linking.key,
            is_pair=bool(config.item_names),
        )

    def _linking(self, disputed: DisputedUnit, key: str) -> OutputSettingsEntry | None:
        """Return the declaration of an output type whose entities the task does not mark."""
        declared: Mapping[str, OutputSettingsEntry] = {
            each.entry.key: each.entry for each in disputed.outputs
        }
        own = declared[key]
        source = own.entity_source
        return own if source is not None and source.output_type not in declared else None

    def worked_out(self, read: ReadUnit) -> ExceptionUnit:
        """Return the unit; it can be slow and is not for the event loop.

        Raises:
            RuntimeError: The item's stored content is broken; the message names none of it.
        """
        fields = item_fields(read.content.columns, read.content.values)
        item = answered_item(fields, is_pair=read.is_pair)
        shown: tuple[Mark, ...] = ()
        if read.linking is not None:
            try:
                shown = _shown_entities(read.content, fields, item, read.linking)
            except StoredPrefillError:
                _log.error("stored content differs from its import: task=%s", read.task_id)
                raise RuntimeError("stored content differs from its import") from None
        return ExceptionUnit(
            self._units.worked_out(read.disputed), read.number, fields, item, shown
        )

    def again(self, unit: ExceptionUnit, disputed: DisputedUnit) -> ExceptionUnit:
        """Return the unit with what was decided by now; it can be slow like ``worked_out``."""
        return ExceptionUnit(
            self._units.worked_out(disputed),
            unit.number,
            unit.fields,
            unit.item,
            unit.shown_entities,
        )
