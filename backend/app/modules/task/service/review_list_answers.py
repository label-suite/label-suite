"""What everybody submitted for the items of a reviewer's list; the only way to it.

Specs 04-01 §審核員的處理狀況與逐列統計; reviewer-list-rows system-design §誰看得到答案. Whoever
calls this has decided which items may be shown; nothing here asks who is looking. An answer is
decoded in a thread, counted, written down as far as the list shows it, and forgotten; how it is
counted and written depends on the registered form of its output type alone (Hard Rule 5). The
reason of a bypass never leaves this file.
"""

import json
import logging
import uuid
from collections import Counter, defaultdict
from collections.abc import Collection, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass, field
from functools import partial
from typing import Any

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_excerpt import AnsweredForm, excerpt, label_text, shortened
from app.modules.task.answer_names import LabelNames
from app.modules.task.answer_statistics import OutputStatistics, OutputTally, relation_name
from app.modules.task.answer_tones import score_tone
from app.modules.task.answer_values import dimension_names
from app.modules.task.repository.review_list_answers import (
    ReviewListAnswerRepository,
    StoredAnswer,
    SubmittedSlot,
)
from app.modules.task.schemas.review_list import (
    ReviewListCountData,
    ReviewListDimensionData,
    ReviewListResultData,
    ReviewListStatisticsData,
)
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = ["ItemAnswers", "ReviewAnswerReader", "StoredAnswerError", "SubmittedSlot"]

PAGE_BYTES = 8 << 20
"""How much of the answers is read for one page; the answers of an item more are read alone."""

MOST_COUNTS = 10
"""How many labels, types or relations of an output type are listed."""

_log = logging.getLogger(__name__)

type _Place = tuple[uuid.UUID, int]
"""A slot and the place of a relation within its answer to an output type."""


class StoredAnswerError(Exception):
    """A submitted answer is not what the settings of its run ask for: the data is broken."""

    def __init__(self) -> None:
        super().__init__("a stored answer is broken")


@dataclass(frozen=True, slots=True)
class ItemAnswers:
    """What the list says of the answers to one item.

    Attributes:
        results: The answer of each unit that is shown, in the settings' order.
        statistics: The answers of everybody who submitted it, in the settings' order.
    """

    results: Mapping[uuid.UUID, list[ReviewListResultData]]
    statistics: list[ReviewListStatisticsData]


@dataclass(frozen=True, slots=True)
class _Written:
    """What is kept of one shown answer until its item is counted.

    Attributes:
        lines: Its beginning; ``None`` without one.
        bypassed: Whether the annotator could not tell.
        scores: The whole value of a score, for its tone; ``None`` for any other.
    """

    lines: list[list[str]] | None
    bypassed: bool
    scores: Mapping[str, Any] | None = field(repr=False)


def _label_names(output: WorkspaceOutput, setting: str | None) -> LabelNames:
    for each in output.entry.fields:
        if each.key == setting:
            return LabelNames(each.kind, output.settings.get(each.key))
    return LabelNames()


def _forms(config: StoredSettings, catalog: WorkspaceCatalog) -> dict[str, AnsweredForm]:
    """Return how the answers to each output type of a task are read, in the settings' order."""
    outputs = workspace_outputs(config, catalog).outputs
    dimensions = dimension_names(config.payload, catalog.settings) if outputs else {}
    found = {}
    for output in outputs:
        key = output.entry.key
        answer = catalog.types.answer_format(key)
        names = _label_names(output, answer.label_setting)
        found[key] = AnsweredForm(answer.presentation, names, dimensions.get(key, ()))
    return found


class _ItemTally:
    """Counts the answers to one item and writes down those that are shown.

    It is used in a thread, one call after the other.
    """

    def __init__(self, forms: Mapping[str, AnsweredForm]) -> None:
        self._forms = forms
        self._slots: list[uuid.UUID] = []
        self._written: dict[uuid.UUID, dict[str, _Written]] = {}
        self._tallies = {
            key: OutputTally(
                form.presentation,
                names=form.names,
                dimensions=form.dimensions,
                relations_by="name",
            )
            for key, form in forms.items()
        }

    def add(self, slot_id: uuid.UUID, outputs: Mapping[str, Any], *, is_shown: bool) -> None:
        """Add the next answer.

        Raises:
            Exception: It has not the shape it must have.
        """
        written = {}
        for key, form in self._forms.items():
            output = outputs.get(key) or {"value": None, "bypassed": False}
            value, bypassed = output["value"], output["bypassed"]
            self._tallies[key].add(value, bypassed=bypassed)
            if is_shown:
                given = None if bypassed else value
                lines = excerpt(form, given)
                scores = given if form.presentation == "scores" else None
                written[key] = _Written(lines, bypassed, scores)
        self._slots.append(slot_id)
        if is_shown:
            self._written[slot_id] = written

    def count(self) -> dict[str, OutputStatistics]:
        """Return the statistics of each output type."""
        return {
            key: tally.result(most_relations=MOST_COUNTS) for key, tally in self._tallies.items()
        }

    def slot_of(self, answer: int) -> uuid.UUID:
        """Return the slot of an answer by the order they were added in."""
        return self._slots[answer]

    def results(
        self, counted: Mapping[str, OutputStatistics]
    ) -> dict[uuid.UUID, list[ReviewListResultData]]:
        """Return the answer of each unit that is shown."""
        return {
            slot_id: [
                ReviewListResultData(
                    output_type=key,
                    lines=each.lines,
                    bypassed=each.bypassed,
                    tone=score_tone(each.scores, counted[key].dimensions),
                )
                for key, each in written.items()
            ]
            for slot_id, written in self._written.items()
        }


def _outputs_in(answer: StoredAnswer) -> dict[str, Any]:
    return {output["kind"]: output for output in json.loads(answer.text)["outputs"]}


def _statistics(
    key: str, form: AnsweredForm, counted: OutputStatistics, relations: Sequence[str]
) -> ReviewListStatisticsData:
    """Return one output type's statistics; ``relations`` are the names of those it lists."""
    counts = [(label_text(each.path), each.count) for each in counted.labels[:MOST_COUNTS]]
    counts += zip(relations, (each.count for each in counted.relations), strict=True)
    return ReviewListStatisticsData(
        output_type=key,
        presentation=form.presentation,
        counts=[ReviewListCountData(name=shortened(name), count=count) for name, count in counts],
        has_more=len(counted.labels) + counted.relation_kinds > MOST_COUNTS,
        dimensions=[
            ReviewListDimensionData(
                name=each.name if len(form.dimensions) > 1 else None,
                mean=each.mean,
                std=each.std,
                lower=each.lower,
                upper=each.upper,
            )
            for each in counted.dimensions
        ],
    )


class ReviewAnswerReader:
    """Reads what was submitted, in the caller's transaction.

    Args:
        db: The caller's session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._answers = ReviewListAnswerRepository(db)
        self._catalog = catalog

    async def slots(
        self, run_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> list[SubmittedSlot]:
        """Return who submitted each item and when, without anything of an answer.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        return await self._answers.slots(run_id, item_ids)

    async def page(
        self, config: StoredSettings, slots: Sequence[SubmittedSlot], shown: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, ItemAnswers | None]:
        """Return what the list says of the answers to each item, as far as they fit on a page.

        Reading stops once ``PAGE_BYTES`` were read, so that no page takes long or much memory.

        Args:
            config: The settings frozen for the run's cycle.
            slots: Every submitted slot of the items, in the order of the page, and only of items
                the caller may see the answers of.
            shown: The units whose own answers are shown.

        Returns:
            The answers by item; ``None`` for one whose answers were not all read. Statistics of a
            part of them would look like the truth, so there are none.

        Raises:
            StoredAnswerError: An answer is broken; the log names its slot.
            Exception: Whatever a read raises, unchanged.
        """
        return await self._read(config, slots, shown, PAGE_BYTES)

    async def item(
        self, config: StoredSettings, slots: Sequence[SubmittedSlot], shown: Collection[uuid.UUID]
    ) -> ItemAnswers:
        """Return the same of one item, however large its answers are.

        Args:
            config: As in ``page``.
            slots: Every submitted slot of the one item; at least one.
            shown: As in ``page``.

        Raises:
            LookupError: There is no slot, or an answer is gone; the message names neither.
            StoredAnswerError: As in ``page``.
            Exception: Whatever a read raises, unchanged.
        """
        [answers] = (await self._read(config, slots, shown, None)).values() or [None]
        if answers is None:
            raise LookupError("a submitted answer is not there")
        return answers

    async def _read(
        self,
        config: StoredSettings,
        slots: Sequence[SubmittedSlot],
        shown: Collection[uuid.UUID],
        most_bytes: int | None,
    ) -> dict[uuid.UUID, ItemAnswers | None]:
        """Read the answers one after the other until ``most_bytes`` of them were read."""
        forms = _forms(config, self._catalog)
        items = {slot.slot_id: slot.item_id for slot in slots}
        tallies = {item_id: _ItemTally(forms) for item_id in items.values()}
        left, read = Counter(items.values()), 0

        def add(answers: Sequence[StoredAnswer]) -> None:
            nonlocal read
            for answer in answers:
                if most_bytes is not None and read >= most_bytes:
                    return
                slot_id = answer.slot_id
                try:
                    read += len(answer.text.encode())
                    outputs = _outputs_in(answer)
                    tallies[items[slot_id]].add(slot_id, outputs, is_shown=slot_id in shown)
                except (ArithmeticError, AttributeError, LookupError, TypeError, ValueError):
                    # What was wrong may name something of the answer, so nothing of it is told.
                    _log.error("storedAnswer=broken assignment=%s", slot_id)
                    raise StoredAnswerError from None
                left[items[slot_id]] -= 1

        async with aclosing(self._answers.submitted_answers(items)) as stored:
            async for answers in stored:
                await to_thread.run_sync(partial(add, answers))
                if most_bytes is not None and read >= most_bytes:
                    break
        whole = {item_id: tally for item_id, tally in tallies.items() if not left[item_id]}
        return dict.fromkeys(tallies) | await self._told(forms, whole)

    async def _told(
        self, forms: Mapping[str, AnsweredForm], tallies: Mapping[uuid.UUID, _ItemTally]
    ) -> dict[uuid.UUID, ItemAnswers]:
        """Return what is said of items whose answers are all counted."""
        counted = await to_thread.run_sync(
            lambda: {item_id: tally.count() for item_id, tally in tallies.items()}
        )
        named = await self._relation_names(
            {
                (key, (tallies[item_id].slot_of(relation.answer), relation.entry))
                for item_id, outputs in counted.items()
                for key, output in outputs.items()
                for relation in output.relations
            }
        )
        found = {}
        for item_id, outputs in counted.items():
            tally = tallies[item_id]
            statistics = []
            for key, output in outputs.items():
                relations = [
                    named[key, (tally.slot_of(each.answer), each.entry)]
                    for each in output.relations
                ]
                statistics.append(_statistics(key, forms[key], output, relations))
            found[item_id] = ItemAnswers(tally.results(outputs), statistics)
        return found

    async def _relation_names(
        self, places: Collection[tuple[str, _Place]]
    ) -> Mapping[tuple[str, _Place], str]:
        """Return what the relations at these places are called, by reading those answers again.

        Only their digests were kept while counting, because there is no limit to how many kinds
        there are; those that are listed are few.
        """
        wanted: defaultdict[uuid.UUID, list[tuple[str, int]]] = defaultdict(list)
        for key, (slot_id, entry) in places:
            wanted[slot_id].append((key, entry))
        found: dict[tuple[str, _Place], str] = {}

        def add(answers: Sequence[StoredAnswer]) -> None:
            for answer in answers:
                outputs = _outputs_in(answer)
                for key, entry in wanted[answer.slot_id]:
                    relation = outputs[key]["value"]["triples"][entry]
                    found[key, (answer.slot_id, entry)] = relation_name(relation)

        if wanted:
            async for answers in self._answers.submitted_answers(wanted):
                await to_thread.run_sync(partial(add, answers))
        return found
