"""Preparing what the search of a list compares (annotator-list-view D2–D4, D7).

A search must look at every item of a person, and opening every record for it takes far too
long. So what an item is found by is made once per configuration version and stored, before the
version is published. A version never changes, so its texts never do either: it does not matter
who writes them, or how often somebody tries.
"""

import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Collection, Mapping
from dataclasses import dataclass, field
from datetime import timedelta
from itertools import batched
from typing import Any

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.clock import MonotonicClock
from app.modules.task.dataset_items import DatasetBinding, DatasetItemSource
from app.modules.task.item_summary import SearchEntry
from app.modules.task.repository import TaskSettingsRow
from app.modules.task.repository.search_texts import (
    PublishedVersion,
    SearchTextRepository,
    UnusedSearchTextRepository,
)
from app.modules.task.service.dataset_rereading import DatasetVersionGoneError, whole_version
from app.modules.task.service.dataset_sources import BoundDatasetSource
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.task_settings_rules import StoredSettings

__all__ = [
    "FilledVersion",
    "PublishedSearchTexts",
    "SearchTextPurge",
    "SearchTextSource",
    "SearchTextWriter",
    "SearchTextsMissing",
    "UnusedSearchTexts",
]

_ITEMS_READ = 20
"""How many records are read before what they gave is looked at; one takes up to 1 MB."""

_ITEMS_WRITTEN = 500
_CHARACTERS_WRITTEN = 8_000_000
"""How much one transaction writes: whichever of the two comes first ends it."""

_PREPARATIONS = 3
"""How often one publication prepares the texts, when the settings change each time."""

_ITEMS_DELETED = 1_000
"""How many texts one transaction of the daily job deletes."""

_PURGE_TIME = timedelta(seconds=240)
"""How long the daily job starts new batches, well before its soft limit."""


@dataclass(frozen=True, slots=True)
class SearchTextSource:
    """What the texts of one configuration version are made from.

    Attributes:
        task_id: The task whose version it is.
        config_version_id: The version.
        config: Its settings.
        dataset_version_id: The dataset version they are for.
    """

    task_id: uuid.UUID
    config_version_id: uuid.UUID
    config: StoredSettings = field(repr=False)
    dataset_version_id: uuid.UUID


class SearchTextsMissing(Exception):  # noqa: N818 - a turn of the publication, not a fault
    """The texts of the settings to publish are not all there; ``source`` says what to make."""

    def __init__(self, source: SearchTextSource) -> None:
        super().__init__("the search texts are not prepared")
        self.source = source


class SearchTextWriter:
    """Prepares the texts of a configuration version and says whether they are all there.

    Args:
        db: A session with nothing unsaved; ``fill`` commits.
        items: Where the items of a dataset version are read.
    """

    def __init__(self, db: AsyncSession, items: DatasetItemSource | None = None) -> None:
        self._db = db
        self._items = items or BoundDatasetSource()
        self._stored = SearchTextRepository(db)
        self._texts = ItemTextReader(db)

    async def is_complete(
        self, config_version_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> bool:
        """Return whether exactly these items have a text; one ``SELECT``.

        A number would not do: the program before this one kept the version when a file was
        replaced, and the texts of the file before may be as many.
        """
        return await self._stored.items(config_version_id) == set(item_ids)

    async def require(
        self, task: TaskSettingsRow, dataset: DatasetBinding, item_ids: Collection[uuid.UUID]
    ) -> None:
        """Make sure that a run of a task can be searched; nothing of an item is read.

        The settings are those the task has now. They only change in a draft, so a cycle that
        goes on froze the same ones.

        Raises:
            SearchTextsMissing: Some have to be prepared first.
        """
        if await self.is_complete(task.config_version_id, item_ids):
            return
        config = _settings(task.config_payload)
        raise SearchTextsMissing(
            SearchTextSource(task.id, task.config_version_id, config, dataset.version_id)
        )

    async def until_prepared[T](self, attempt: Callable[[], Awaitable[T]]) -> T:
        """Do something that needs every text, and prepare them whenever some are missing.

        ``attempt`` calls ``require`` after it has locked the task and before it writes. Its
        transaction ends before anything is prepared, so nobody waits for that, and it starts
        from the beginning afterwards, because the settings may be others by then.

        Raises:
            SearchTextsMissing: The settings changed while each of ``_PREPARATIONS`` ran, or the
                files did: the version that was read may have lost its content by then.
            Exception: Whatever the attempt or the preparing raises, unchanged.
        """
        for _ in range(_PREPARATIONS):
            try:
                return await attempt()
            except SearchTextsMissing as missing:
                await self._db.rollback()
                try:
                    await self.fill(missing.source)
                except DatasetVersionGoneError:
                    # Somebody replaced the files, and with them the settings.
                    await self._db.rollback()
        return await attempt()

    async def fill(self, source: SearchTextSource) -> int:
        """Prepare the texts that are missing and commit them, some hundred at a time.

        Texts of items that are not in the dataset version go first. They are only deleted under
        the lock a publication holds, and only while the task uses this very dataset version:
        whoever started from what the task had before must not delete what is prepared now.

        It can be stopped at any moment and called again, also by several at once: it only reads
        the items that had no text when it began, and what is committed stays. A batch holds a
        lock for moments, so that everybody else goes on writing.

        Returns:
            How many items it read; none when the task uses another dataset version by now.

        Raises:
            DatasetVersionGoneError: The version lost its content meanwhile. That only happens to
                one no run uses, never to a version that was published.
            sqlalchemy.exc.SQLAlchemyError: A read or a write failed; it is passed on unchanged.
            LookupError, TypeError, ValueError: A record cannot be read. The message holds
                nothing of it.
        """
        async with whole_version(self._db, source.dataset_version_id):
            return await self._fill(source)

    async def _fill(self, source: SearchTextSource) -> int:
        item_ids = await self._items.item_ids(self._db, source.task_id, source.dataset_version_id)
        there = await self._stored.items(source.config_version_id)
        if not await self._delete_stale(source, there - set(item_ids)):
            return 0
        missing = [item for item in item_ids if item not in there]
        waiting: list[SearchEntry] = []
        for some in batched(missing, _ITEMS_READ):
            waiting += await self._entries(source, some)
            if (
                len(waiting) >= _ITEMS_WRITTEN
                or sum(len(entry.text) for entry in waiting) >= _CHARACTERS_WRITTEN
            ):
                await self._write(source.config_version_id, waiting)
                waiting = []
        if waiting:
            await self._write(source.config_version_id, waiting)
        return len(missing)

    async def _delete_stale(self, source: SearchTextSource, stale: Collection[uuid.UUID]) -> bool:
        """Delete the texts of other items, some at a time; return whether the source stands."""
        for some in batched(stale, _ITEMS_WRITTEN):
            await self._db.commit()  # SQLite cannot write in a transaction that read old data.
            if not await self._stored.lock_if_current(
                source.task_id, source.config_version_id, source.dataset_version_id
            ):
                await self._db.rollback()
                return False
            await self._stored.delete_items(source.config_version_id, some)
            await self._db.commit()
        return True

    async def _entries(
        self, source: SearchTextSource, item_ids: Collection[uuid.UUID]
    ) -> list[SearchEntry]:
        return await self._texts.search_entries(
            source.config, source.dataset_version_id, list(item_ids)
        )

    async def _write(self, config_version_id: uuid.UUID, entries: list[SearchEntry]) -> None:
        await self._stored.add_texts(config_version_id, entries)
        await self._db.commit()


@dataclass(frozen=True, slots=True)
class FilledVersion:
    """What became of one configuration version whose texts were not all there.

    Attributes:
        id: The version.
        items: How many items were prepared now.
        failure: The type of the error when its data cannot be read, else ``None``.
    """

    id: uuid.UUID
    items: int = 0
    failure: str | None = None


class PublishedSearchTexts:
    """Prepares what was published before publishing did it.

    Args:
        db: A session of its own; ``fill`` commits.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._items = BoundDatasetSource()
        self._stored = SearchTextRepository(db)
        self._writer = SearchTextWriter(db, self._items)

    async def fill(self) -> AsyncIterator[FilledVersion]:
        """Prepare every version a list is open under now, one after the other.

        Yields:
            The versions something was missing of. One whose data cannot be read is reported and
            does not stop the others; searching its list goes on failing.

        Raises:
            sqlalchemy.exc.SQLAlchemyError, OSError: The database failed; what was committed
                stays.
        """
        for version in await self._stored.published():
            try:
                item_ids = await self._items.item_ids(
                    self._db, version.task_id, version.dataset_version_id
                )
                if await self._writer.is_complete(version.config_version_id, item_ids):
                    continue
                items = await self._writer.fill(_source(version))
            except (SQLAlchemyError, OSError):
                raise
            except Exception as error:
                await self._db.rollback()
                yield FilledVersion(version.config_version_id, failure=type(error).__name__)
            else:
                yield FilledVersion(version.config_version_id, items)


def _source(version: PublishedVersion) -> SearchTextSource:
    return SearchTextSource(
        version.task_id,
        version.config_version_id,
        _settings(version.settings),
        version.dataset_version_id,
    )


def _settings(payload: Mapping[str, Any]) -> StoredSettings:
    """Return the settings of a version; only what its payload holds says how to make a text."""
    return StoredSettings.from_payload(
        name="",
        sampling_value=0,
        payload=payload,
        agreement_overrides={},
        reset_setting_keys=(),
    )


@dataclass(frozen=True, slots=True)
class SearchTextPurge:
    """What one run of the daily job did.

    Attributes:
        deleted: How many texts it deleted.
        complete: Whether none is left for the next day.
    """

    deleted: int
    complete: bool


class UnusedSearchTexts:
    """Deletes the texts no list is searched by any more, so that a task keeps two sets at most.

    What is being prepared belongs to the settings the task has at that moment and is never
    deleted. When they are replaced meanwhile, the publication counts again and notices.

    Args:
        db: The daily task's sync session; committed once per batch.
        timer: Monotonic seconds that measure the time budget.
    """

    def __init__(self, db: Session, *, timer: MonotonicClock = time.monotonic) -> None:
        self._db = db
        self._timer = timer
        self._stored = UnusedSearchTextRepository(db)

    def purge(self) -> SearchTextPurge:
        """Delete them batch by batch until the time is up; safe to repeat.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The database failed; what was committed stays.
        """
        deadline = self._timer() + _PURGE_TIME.total_seconds()
        deleted = 0
        for version_id in self._stored.unused():
            while True:
                if self._timer() >= deadline:
                    return SearchTextPurge(deleted, complete=False)
                found = self._stored.delete_some(version_id, _ITEMS_DELETED)
                self._db.commit()
                deleted += found
                if found < _ITEMS_DELETED:
                    break
        return SearchTextPurge(deleted, complete=True)
