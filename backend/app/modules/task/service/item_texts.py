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
from app.modules.task.item_fields import ContentColumn, content_columns, readable
from app.modules.task.item_summary import (
    ID_COLUMN,
    ItemSummary,
    RunItem,
    SearchEntry,
    sample_label,
    search_columns,
    search_entry,
    search_needs_spelling,
    shows_a_number,
    summarise,
    summary_columns,
)
from app.modules.task.output_settings_rules import OutputSettingsEntry
from app.modules.task.prefill_sources import prefill_sources
from app.modules.task.task_settings_rules import StoredSettings

__all__ = [
    "AnsweringContent",
    "ItemTextReader",
    "ListText",
    "OutputPrefill",
    "StoredPrefillError",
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


@dataclass(frozen=True)
class AnsweringContent:
    """What was read of one item, before anything is made of it.

    Attributes:
        columns: The columns of the question, for ``item_fields``.
        values: The values of those and of the columns that prefill.
        sources: The column of each output type that is prefilled, in the task's order.
        shapes: The shape the whole of each such column has.
    """

    columns: tuple[ContentColumn, ...] = field(repr=False)
    values: Mapping[str, object] = field(repr=False)
    sources: Mapping[str, str] = field(repr=False)
    shapes: Mapping[str, str] = field(repr=False)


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


def prefills_of(content: AnsweringContent) -> tuple[OutputPrefill, ...]:
    """Return the prefills of an item; it reads nothing and can take a second for the largest.

    An empty list is given as ``empty`` whatever the column holds elsewhere, so every item has
    a prefill for the same output types.

    Raises:
        StoredPrefillError: A value is missing or has another shape than the rest of its
            column. It is never treated as no prefill, and the error names nothing.
    """
    prefills: list[OutputPrefill] = []
    for output_type, column in content.sources.items():
        found = dataset_service.read_prefill(content.values.get(column), readable)
        if found is None or found.shape not in ("empty", content.shapes[column]):
            raise StoredPrefillError
        prefills.append(OutputPrefill(output_type, found.shape, found.value))
    return tuple(prefills)


class ItemTextReader:
    """Reads the texts items are shown by; only reads, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def labels(
        self, config: StoredSettings, version_id: uuid.UUID, items: Sequence[RunItem]
    ) -> Mapping[uuid.UUID, str]:
        """Return the label of each item: all of them their ``id``, or all their position.

        Args:
            config: The settings frozen for the run's cycle. An ``id`` whose role is an output
                is not read at all.
            version_id: The dataset version frozen for the cycle.
            items: Items of that version, at most 100.

        Raises:
            LookupError, ValueError, RuntimeError: Programming errors, as
                ``is_public_in_every_record`` and ``public_values`` raise them.
        """
        if not items:
            return {}
        named = config.field_roles.get(ID_COLUMN) != "output" and (
            await dataset_service.is_public_in_every_record(self._db, version_id, ID_COLUMN)
        )
        if not named:
            return {item.item_id: sample_label(item, None) for item in items}
        values = await dataset_service.public_values(
            self._db, [item.item_id for item in items], [ID_COLUMN]
        )
        return {item.item_id: sample_label(item, values.get(item.item_id, {})) for item in items}

    async def list_summaries(
        self,
        config: StoredSettings,
        version_id: uuid.UUID,
        items: Sequence[RunItem],
        locale: str,
    ) -> Mapping[uuid.UUID, ListText]:
        """Return the label and the summary of each item, from one read of its values.

        All labels are the ``id``, or all are the position. Where they are the position, no
        value of an ``id`` is read, so none can be a summary either.

        Args:
            config: The settings frozen for the run's cycle. An ``id`` whose role is an output
                is not read at all.
            version_id: The dataset version frozen for the cycle.
            items: Items of that version, at most 100.
            locale: The language of the request.

        Raises:
            LookupError, ValueError, RuntimeError: Programming errors, as
                ``is_public_in_every_record`` and ``iter_public_values`` raise them.
        """
        if not items:
            return {}
        named = await self.names_by_id(config, version_id)
        # What an item is found by covers what it is named and summed up by.
        columns = search_columns(config, named=named)
        if not columns:
            return {item.item_id: ListText(*[sample_label(item, None)] * 2) for item in items}

        def shows_number(values: Mapping[str, object]) -> bool:
            return isinstance(values.get(ID_COLUMN), float) or shows_a_number(
                config, values, allow_id=True
            )

        listed = {item.item_id: item for item in items}
        found: dict[uuid.UUID, ListText] = {}
        for some in batched(listed, _ITEMS_AT_ONCE):
            async for item_id, values in dataset_service.iter_public_values(
                self._db, some, columns, needs_spelling=shows_number
            ):
                label = sample_label(listed[item_id], values if named else None)
                summary = summarise(config, values, locale, allow_id=True).text
                found[item_id] = ListText(label, label if summary is None else summary)
        return found

    async def names_by_id(self, config: StoredSettings, version_id: uuid.UUID) -> bool:
        """Return whether a list of the version's items shows their ``id``: all of them or none.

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
        before the next one is decoded.

        Args:
            config: The settings the texts are for.
            version_id: The dataset version of the items.
            item_ids: Items of it, at most 100.

        Raises:
            LookupError, ValueError, RuntimeError: As ``list_summaries`` raises them, or a
                record that is not JSON.
        """
        named = await self.names_by_id(config, version_id)
        columns = search_columns(config, named=named)
        if not columns:
            return [search_entry(config, item_id, {}, named=False) for item_id in item_ids]
        return [
            search_entry(config, item_id, values, named=named)
            async for item_id, values in dataset_service.iter_public_values(
                self._db, item_ids, columns, needs_spelling=partial(search_needs_spelling, config)
            )
        ]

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
                needs_spelling=partial(shows_a_number, config, allow_id=False),
            ):
                found[item_id] = summarise(config, values, locale, allow_id=False)
        return found

    async def answering(
        self,
        config: StoredSettings,
        version_id: uuid.UUID,
        item_id: uuid.UUID,
        declarations: Mapping[str, OutputSettingsEntry],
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

        Raises:
            KeyError: The item does not exist; a programming error.
            LookupError: The version is not a sealed one; a programming error.
            Exception: Whatever a read raises, unchanged.
        """
        columns = content_columns(config)
        facts = await dataset_service.version_column_facts(self._db, version_id)
        sources = prefill_sources(config, facts, declarations)
        shapes = {name: facts[name].shape for name in sources.values()}
        names = dict.fromkeys([*(column.name for column in columns), *sources.values()])
        values: Mapping[str, object] = {}
        if names:
            values = (await dataset_service.public_values(self._db, [item_id], names))[item_id]
        return AnsweringContent(columns, values, sources, shapes)
