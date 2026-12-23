"""The labels and the texts of items, and the only place the task module reads public values.

The rules are pure functions: ``item_summary`` names and sums up an item, ``item_fields`` turns
it into a question. Every list of a run's items goes through ``labels`` (#773, then #775 and
#1258), so that one item has one name on all of them. What is read is named by the frozen
settings, so a column that must not be shown never gets here.
"""

import uuid
from collections.abc import Mapping, Sequence
from functools import partial
from itertools import batched

from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.dataset.service as dataset_service
from app.modules.task.item_fields import ContentColumn
from app.modules.task.item_summary import (
    ID_COLUMN,
    ItemSummary,
    RunItem,
    sample_label,
    shows_a_number,
    summarise,
    summary_columns,
)
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["ItemTextReader"]

_ITEMS_AT_ONCE = 20
"""How many items one statement reads."""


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
