"""The labels and the texts of items, and the only place the task module reads public values.

The rules are pure functions: ``item_summary`` names and sums up an item, ``item_fields`` turns
it into a question. Every list of a run's items goes through ``labels`` (#773, then #775 and
#1258), so that one item has one name on all of them. What is read is named by the frozen
settings, so a column that must not be shown never gets here.
"""

import asyncio
import uuid
from collections.abc import Mapping, Sequence
from itertools import batched

from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.dataset.service as dataset_service
from app.modules.task.item_fields import ContentColumn
from app.modules.task.item_summary import (
    ID_COLUMN,
    ItemSummary,
    RunItem,
    sample_label,
    summarise,
    summary_columns,
)
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["ItemTextReader"]

_ITEMS_AT_ONCE = 20
"""How many items are held decoded at a time; one takes up to 1 MB."""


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

    async def queue_summaries(
        self, config: StoredSettings, item_ids: Sequence[uuid.UUID], locale: str
    ) -> Mapping[uuid.UUID, ItemSummary]:
        """Return the summary of each item for an annotator, who never sees an ``id`` in it.

        The items are read and summed up a few at a time, because a page of the largest ones
        does not fit in memory at once.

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

        def sum_up(
            values: Mapping[uuid.UUID, Mapping[str, object]],
        ) -> dict[uuid.UUID, ItemSummary]:
            return {
                item_id: summarise(config, each, locale, allow_id=False)
                for item_id, each in values.items()
            }

        if not columns:
            return sum_up(dict.fromkeys(item_ids, {}))
        found: dict[uuid.UUID, ItemSummary] = {}
        for some in batched(item_ids, _ITEMS_AT_ONCE):
            values = await dataset_service.public_values(self._db, some, columns)
            found |= await asyncio.to_thread(sum_up, values)
        return found

    async def content(
        self, columns: Sequence[ContentColumn], item_id: uuid.UUID
    ) -> Mapping[str, object]:
        """Return an item's values for ``item_fields``, which turns them into text.

        The two are apart so that the text of a large item is made after the snapshot.

        Args:
            columns: The columns of ``content_columns``; no other one is read.
            item_id: An existing item; the caller has checked whose it is.

        Raises:
            KeyError: The item does not exist; a programming error.
            Exception: Whatever the read raises, unchanged.
        """
        if not columns:
            return {}
        names = [column.name for column in columns]
        return (await dataset_service.public_values(self._db, [item_id], names))[item_id]
