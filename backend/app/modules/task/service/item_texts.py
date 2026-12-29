"""The labels and the texts of items, and the only place the task module reads public values.

The rules are pure functions: ``item_summary`` names and sums up an item, ``item_fields`` turns
it into a question and ``prefill_sources`` says which columns its answers start with. Every list
of a run's items goes through ``list_summaries`` (#773, #1338, then #1258), so that one item has
one name on all of them. What is read is named by the frozen settings, so a column that must not be
shown never gets here.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from functools import partial
from itertools import batched
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.dataset.service as dataset_service
from app.modules.task.item_fields import ContentColumn, ItemField, content_columns
from app.modules.task.item_summary import (
    ID_COLUMN,
    ItemSummary,
    RunItem,
    SearchEntry,
    numbers_searched,
    numbers_shown,
    sample_label,
    search_columns,
    search_entry,
    summarise,
    summary_columns,
)
from app.modules.task.item_turns import turn_places
from app.modules.task.output_settings_rules import OutputSettingsEntry
from app.modules.task.prefill_sources import declared_column, prefill_sources
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.value_text import readable

__all__ = [
    "AnsweringContent",
    "ItemTextReader",
    "ListText",
    "OutputPrefill",
    "StoredPrefillError",
    "UnitHeader",
    "prefills_of",
]

_ITEMS_AT_ONCE = 20
"""How many items one statement reads."""


@dataclass(frozen=True, slots=True)
class ListText:
    """What a row of a list shows of an item.

    Attributes:
        label: What the item is called: its ``id`` or its position.
        summary: What it is summed up by; the label when nothing of it gives a text.
    """

    label: str = field(repr=False)
    summary: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class UnitHeader:
    """What a reviewer's left column shows of an item, once for all of its units.

    Attributes:
        label: What the item is called: its ``id`` or its position.
        summary: The summary an annotator sees of it as well.
    """

    label: str = field(repr=False)
    summary: ItemSummary


@dataclass(frozen=True)
class AnsweringContent:
    """What was read of one item, before anything is made of it.

    Attributes:
        columns: The columns of the question, for ``item_fields``.
        values: The values of those and of the columns that prefill.
        sources: The column of each output type that is prefilled, in the task's order.
        shapes: The shape the whole of each such column has.
        unplaced: Which of those columns hold entities some of which have no place.
    """

    columns: tuple[ContentColumn, ...] = field(repr=False)
    values: Mapping[str, object] = field(repr=False)
    sources: Mapping[str, str] = field(repr=False)
    shapes: Mapping[str, str] = field(repr=False)
    unplaced: frozenset[str] = field(repr=False)


@dataclass(frozen=True)
class OutputPrefill:
    """What one output type's answer starts with; the shapes are those of the response."""

    output_type: str
    shape: str
    value: Any = field(repr=False)


class StoredPrefillError(Exception):
    """A stored value is not what was counted when its file was imported: the data is broken."""

    def __init__(self) -> None:
        super().__init__("a stored value is not what was counted on import")


def _spelled_label(values: Mapping[str, object]) -> set[str]:
    """Return the ``id`` when it is a number, which a label writes as the file does."""
    return {ID_COLUMN} if isinstance(values.get(ID_COLUMN), float) else set()


def _by_place(piece: Any, places: Mapping[str, int]) -> Any:
    """Return a marked piece with the place of its turn for the number the dataset wrote.

    A number nobody or more than one turn has is as none at all, and what was written does not get
    out: it could be anything (Hard Rule 6).
    """
    return {**piece, "utterance": places.get(piece["utterance"])}


def _in_turns(shape: str, value: Any, places: Mapping[str, int]) -> Any:
    if shape == "spans":
        return [_by_place(span, places) for span in value]
    if shape == "triples":
        ends = ("first", "relation", "second")
        return [each | {end: _by_place(each[end], places) for end in ends} for each in value]
    return value


def prefills_of(
    content: AnsweringContent, fields: Sequence[ItemField]
) -> tuple[OutputPrefill, ...]:
    """Return the prefills of an item; it reads nothing and can take a second for the largest.

    An empty list is given as ``empty`` whatever the column holds elsewhere, so every item has
    a prefill for the same output types.

    Args:
        content: What was read of the item.
        fields: The question made of it, which says how the turns of a dialogue are called.

    Raises:
        StoredPrefillError: A value is missing or has another shape than the rest of its
            column. It is never treated as no prefill, and the error names nothing.
    """
    turns = next((each.turns for each in fields if each.turns is not None), ())
    places = turn_places(turns)
    prefills: list[OutputPrefill] = []
    for output_type, column in content.sources.items():
        found = dataset_service.read_prefill(
            content.values.get(column), readable, unplaced=column in content.unplaced
        )
        if found is None or found.shape not in ("empty", content.shapes[column]):
            raise StoredPrefillError
        value = _in_turns(found.shape, found.value, places)
        prefills.append(OutputPrefill(output_type, found.shape, value))
    return tuple(prefills)


class ItemTextReader:
    """Reads the texts items are shown by; only reads, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_summaries(
        self,
        config: StoredSettings,
        items: Sequence[RunItem],
        locale: str,
        *,
        named: bool,
    ) -> Mapping[uuid.UUID, ListText]:
        """Return the label and the summary of each item, from one read of its values.

        All labels are the ``id``, or all are the position. Where they are the position, no
        value of an ``id`` is read, so none can be a summary either.

        Args:
            config: The settings frozen for the run's cycle. An ``id`` whose role is an output
                is not read at all.
            items: Items of the run, at most 100.
            locale: The language of the request.
            named: Whether they show their ``id``, as ``names_by_id`` said when they were prepared.

        Raises:
            LookupError, ValueError: Programming errors, as ``iter_public_values`` raises them.
        """
        if not items:
            return {}
        # What an item is found by covers what it is named and summed up by.
        columns = search_columns(config, named=named)
        if not columns:
            return {item.item_id: ListText(*[sample_label(item, None)] * 2) for item in items}

        def spelled(values: Mapping[str, object]) -> set[str]:
            return _spelled_label(values) | numbers_shown(config, values, allow_id=True)

        listed = {item.item_id: item for item in items}
        found: dict[uuid.UUID, ListText] = {}
        for some in batched(listed, _ITEMS_AT_ONCE):
            async for item_id, values in dataset_service.iter_public_values(
                self._db, some, columns, spelled=spelled
            ):
                label = sample_label(listed[item_id], values if named else None)
                summary = summarise(config, values, locale, allow_id=True).text
                found[item_id] = ListText(label, label if summary is None else summary)
        return found

    async def names_by_id(self, config: StoredSettings, version_id: uuid.UUID) -> bool:
        """Return whether a list of the version's items shows their ``id``: all of them or none.

        It may read every record of the version. Only what prepares the texts calls it, never a
        request of somebody who annotates.

        Raises:
            LookupError, RuntimeError: As ``is_public_in_every_record`` raises them.
        """
        return config.field_roles.get(ID_COLUMN) != "output" and (
            await dataset_service.is_public_in_every_record(self._db, version_id, ID_COLUMN)
        )

    async def search_entries(
        self, config: StoredSettings, version_id: uuid.UUID, item_ids: Sequence[uuid.UUID]
    ) -> list[SearchEntry]:
        """Return what each item is found by, whole, from the rule its summary comes from.

        Only the columns of ``search_columns`` are named in a query. Each item becomes its text
        before the next one is decoded, in another thread: a whole dataset is prepared this way.

        Args:
            config: The settings the texts are for.
            version_id: The dataset version of the items.
            item_ids: Items of it, at most 100.

        Raises:
            LookupError, ValueError, RuntimeError: As ``names_by_id`` and ``list_summaries``
                raise them, or a record that is not JSON.
        """
        named = await self.names_by_id(config, version_id)
        columns = search_columns(config, named=named)
        if not columns:
            return [search_entry(config, item_id, {}, named=False) for item_id in item_ids]
        return await dataset_service.from_public_values(
            self._db,
            item_ids,
            columns,
            lambda item_id, values: search_entry(config, item_id, values, named=named),
            spelled=partial(numbers_searched, config),
        )

    async def queue_summaries(
        self, config: StoredSettings, item_ids: Sequence[uuid.UUID], locale: str
    ) -> Mapping[uuid.UUID, ItemSummary]:
        """Return the summary of each item for an annotator, who never sees an ``id`` in it.

        Each item is summed up before the next one is decoded, because a page of the largest
        ones does not fit in memory at once.

        Args:
            config: The settings frozen for the run's cycle.
            item_ids: The items; the caller has checked whose they are.
            locale: The language of the request.

        Returns:
            One entry per item that exists.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        columns = summary_columns(config, allow_id=False)
        if not columns:
            return {item_id: summarise(config, {}, locale, allow_id=False) for item_id in item_ids}

        found: dict[uuid.UUID, ItemSummary] = {}
        for some in batched(item_ids, _ITEMS_AT_ONCE):
            async for item_id, values in dataset_service.iter_public_values(
                self._db,
                some,
                columns,
                spelled=partial(numbers_shown, config, allow_id=False),
            ):
                found[item_id] = summarise(config, values, locale, allow_id=False)
        return found

    async def label(self, item: RunItem, *, named: bool) -> str:
        """Return what one item is called; its ``id`` is not read when it is not named by it.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        return (await self.labels([item], named=named))[item.item_id]

    async def labels(self, items: Sequence[RunItem], *, named: bool) -> Mapping[uuid.UUID, str]:
        """Return what each of some items is called, at most 100, as ``label`` does for one.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        if not named:
            return {item.item_id: sample_label(item, None) for item in items}
        listed = {item.item_id: item for item in items}
        found: dict[uuid.UUID, str] = {}
        for some in batched(listed, _ITEMS_AT_ONCE):
            async for item_id, values in dataset_service.iter_public_values(
                self._db, some, [ID_COLUMN], spelled=_spelled_label
            ):
                found[item_id] = sample_label(listed[item_id], values)
        return found

    async def unit_headers(
        self, config: StoredSettings, items: Sequence[RunItem], locale: str, *, named: bool
    ) -> Mapping[uuid.UUID, UnitHeader]:
        """Return the label and the summary of each item, from one read of its values.

        The summary is the one of ``queue_summaries``, which never shows an ``id``.

        Args:
            config: The settings frozen for the run's cycle.
            items: Items of the run, at most 100.
            locale: The language of the request.
            named: Whether they show their ``id``, as ``names_by_id`` said when they were prepared.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        columns = dict.fromkeys(summary_columns(config, allow_id=False))
        if named:
            columns |= {ID_COLUMN: None}
        listed = {item.item_id: item for item in items}

        def header(item_id: uuid.UUID, values: Mapping[str, object]) -> UnitHeader:
            summary = summarise(config, values, locale, allow_id=False)
            return UnitHeader(sample_label(listed[item_id], values if named else None), summary)

        if not columns:
            return {item_id: header(item_id, {}) for item_id in listed}

        def spelled(values: Mapping[str, object]) -> set[str]:
            return _spelled_label(values) | numbers_shown(config, values, allow_id=False)

        found: dict[uuid.UUID, UnitHeader] = {}
        for some in batched(listed, _ITEMS_AT_ONCE):
            async for item_id, values in dataset_service.iter_public_values(
                self._db, some, tuple(columns), spelled=spelled
            ):
                found[item_id] = header(item_id, values)
        return found

    async def answering(
        self,
        config: StoredSettings,
        version_id: uuid.UUID,
        item_id: uuid.UUID,
        declarations: Mapping[str, OutputSettingsEntry],
        unplaced: frozenset[str] = frozenset(),
    ) -> AnsweringContent:
        """Return an item's values for ``item_fields`` and ``prefills_of``.

        They turn them into a question and are apart so that the work on a large item is done
        after the snapshot. Only a column that is shown or that does prefill is named in a
        query; whether one could is told by what was counted on import, never by the records.
        That is read for every item, also when nothing can prefill or the settings are
        incomplete, so that not even the number of queries tells why there is no prefill.

        Args:
            config: The settings frozen for the run's cycle.
            version_id: The dataset version frozen for the cycle.
            item_id: An existing item of it; the caller has checked whose it is.
            declarations: What the output types declare; none to prefill nothing.
            unplaced: The output types whose marks may lack a place.

        Raises:
            KeyError: The item does not exist; a programming error.
            LookupError: The version is not a sealed one; a programming error.
            Exception: Whatever a read raises, unchanged.
        """
        columns = content_columns(config)
        facts = await dataset_service.version_column_facts(self._db, version_id)
        sources = prefill_sources(config, facts, declarations, unplaced=unplaced)
        nowhere = frozenset(name for name in sources.values() if facts[name].unplaced)
        shapes = {
            name: "spans" if name in nowhere else facts[name].shape for name in sources.values()
        }
        names = dict.fromkeys([*(column.name for column in columns), *sources.values()])
        values: Mapping[str, object] = {}
        if names:
            values = (await dataset_service.public_values(self._db, [item_id], names))[item_id]
        return AnsweringContent(columns, values, sources, shapes, nowhere)

    async def declared_values(
        self,
        config: StoredSettings,
        version_id: uuid.UUID,
        item_id: uuid.UUID,
        output_type: str,
    ) -> object:
        """Return an item's value of the column that names the entities of ``output_type``.

        Only for somebody who corrects relations in a task that marks no entities itself: in any
        other task they are the answer, and the caller must not ask. Whether there is such a
        column is told by ``declared_column``; the name of one that may not be used is not sent.

        Args:
            config: The settings frozen for the run's cycle.
            version_id: The dataset version frozen for the cycle.
            item_id: An existing item of it.
            output_type: The output type the settings declare the column for.

        Returns:
            The value, or ``None`` without a column to use.

        Raises:
            KeyError, LookupError: As ``answering`` raises them.
            Exception: Whatever a read raises, unchanged.
        """
        if output_type not in config.prefill_fields:
            return None
        facts = await dataset_service.version_column_facts(self._db, version_id)
        column = declared_column(config, facts, output_type)
        if column is None:
            return None
        values = await dataset_service.public_values(self._db, [item_id], [column])
        return values[item_id].get(column)
