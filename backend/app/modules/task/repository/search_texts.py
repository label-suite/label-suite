"""The prepared texts a list is searched by (repository layer; B1, B5).

``task_item_search_text`` has one row per configuration version and dataset item. Nothing here
gives a text out: the rows are written and compared in the database, and a search only
gets to know which items match.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Integer,
    Select,
    SQLColumnExpression,
    String,
    and_,
    bindparam,
    case,
    cast,
    delete,
    exists,
    func,
    literal_column,
    or_,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import dialect_insert
from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.item_summary import CountWords, SearchEntry
from app.modules.task.models import (
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskConfigVersion,
    TaskItemSearchText,
    TaskRunCycle,
)
from app.modules.task.repository.annotator_share import own_slots, prepared_text, slot_is_named

__all__ = ["Matches", "PublishedVersion", "SearchTextRepository", "UnusedSearchTextRepository"]


@dataclass(frozen=True, slots=True)
class PublishedVersion:
    """A configuration version that a list can be opened under now, and its dataset version."""

    task_id: uuid.UUID
    config_version_id: uuid.UUID
    dataset_version_id: uuid.UUID
    settings: Mapping[str, Any] = field(repr=False)


@dataclass(slots=True)
class Matches:
    """What comparing the texts of a share gave.

    Attributes:
        items: The items that match.
        prepared: How many items of the share have a text at all.
        named: Whether lists show the items by their ``id``; the same for all of them.
    """

    items: set[uuid.UUID] = field(default_factory=set)
    prepared: int = 0
    named: bool = False


class SearchTextRepository:
    """Writes and compares prepared texts; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add_texts(self, config_version_id: uuid.UUID, entries: Sequence[SearchEntry]) -> None:
        """Add the texts of some items; one that somebody else just wrote stays as it is.

        The text of an item under a version is always the same, so it never matters whose it is.
        """
        statement = dialect_insert(self._session, TaskItemSearchText).on_conflict_do_nothing()
        await self._session.execute(
            statement,
            [
                {
                    "dataset_item_id": entry.item_id,
                    "config_version_id": config_version_id,
                    "search_text": entry.text,
                    "named_by_id": entry.named,
                    "summary_count": entry.count,
                    "summary_count_kind": entry.count_kind,
                }
                for entry in entries
            ],
        )

    async def items(self, config_version_id: uuid.UUID) -> set[uuid.UUID]:
        """Return every item that has a text under this version."""
        text = TaskItemSearchText
        found = await self._session.scalars(
            select(text.dataset_item_id).where(text.config_version_id == config_version_id)
        )
        return set(found)

    async def lock_if_current(
        self, task_id: uuid.UUID, config_version_id: uuid.UUID, dataset_version_id: uuid.UUID
    ) -> bool:
        """Lock an open task and return whether this version is used with this dataset version.

        It is the lock a publication holds from before it looks at the texts until its run is
        committed. The row is written with the value it has, because ``updated_at`` is what an
        editor's page is compared with. What the task uses is read in a statement of its own:
        after a wait it has to see what the other transaction committed.

        Returns:
            Whether everything the task uses the version with is this dataset version; ``False``
            also for a task that is archived. The caller ends the transaction either way.
        """
        await self._session.execute(
            update(Task)
            .where(Task.id == task_id)
            .values(updated_at=Task.updated_at)
            .execution_options(synchronize_session=False)
        )
        row = (
            await self._session.execute(
                select(
                    case(
                        (
                            Task.current_config_version_id == config_version_id,
                            Task.dataset_version_id,
                        )
                    ),
                    TaskRunCycle.dataset_version_id,
                )
                .select_from(Task)
                .outerjoin(
                    TaskRunCycle,
                    and_(
                        TaskRunCycle.id == Task.current_run_cycle_id,
                        TaskRunCycle.config_version_id == config_version_id,
                    ),
                )
                .where(Task.id == task_id, Task.archived_at.is_(None))
            )
        ).one_or_none()
        return row is not None and set(row) - {None} == {dataset_version_id}

    async def delete_items(
        self, config_version_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> None:
        """Delete the texts of some items under this version, each by its key."""
        table = TaskItemSearchText.metadata.tables[TaskItemSearchText.__tablename__]
        connection = await self._session.connection()
        await connection.execute(
            delete(table).where(
                table.c.dataset_item_id == bindparam("item"),
                table.c.config_version_id == config_version_id,
            ),
            [{"item": item_id} for item_id in item_ids],
        )

    async def named_by_id(
        self, config_version_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, bool | None]:
        """Return whether a list shows the items of some slots by their ``id``, by slot.

        It was decided for the whole dataset version when the texts were prepared, so no other
        item is read for it. An item that was not prepared has ``None``.
        """
        slot = TaskAnnotationAssignment
        rows = await self._session.execute(
            select(slot.id, slot_is_named(config_version_id)).where(slot.id.in_(assignment_ids))
        )
        return {slot_id: named for slot_id, named in rows}

    async def matching(
        self, config_version_id: uuid.UUID, share: ShareKey, needle: str, words: CountWords
    ) -> Matches:
        """Return the items of a share whose text, or count in words, has ``needle`` in it.

        ``needle`` is compared as it is: no character stands for others.

        It goes through the caller's own slots and looks up the text of each, so that how long
        it takes says nothing about what others hold (``own_slots``). Each text is read once.

        Args:
            config_version_id: The version frozen for the run's cycle.
            share: Whose items; nobody else's are ever returned.
            needle: From ``needle_of``.
            words: The words of a summary that is a count, in the language of the page.
        """
        text = TaskItemSearchText
        counted = cast(text.summary_count, String) + case(
            (and_(text.summary_count_kind == "items", text.summary_count == 1), words.one_item),
            (text.summary_count_kind == "items", words.items),
            (text.summary_count == 1, words.one_field),
            else_=words.fields,
        )
        matches = or_(
            self._has(text.search_text, needle),
            and_(text.summary_count.is_not(None), self._has(counted, needle)),
        )
        slot = TaskAnnotationAssignment

        def own[*Row](statement: Select[*Row]) -> Select[*Row]:
            return (
                statement.select_from(slot)
                .outerjoin(
                    TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id
                )
                .outerjoin(text, prepared_text(config_version_id))
                .where(*own_slots([share]))
            )

        compared = select(text.dataset_item_id, text.named_by_id, matches)
        if self._is_sqlite:
            # The key gives the rows of the texts without reading one. SQLite sorts them for
            # ``IN`` and reads the texts in the order they are stored in; one by one in the
            # order of the slots it takes several times as long for a large share.
            row = literal_column(f"{text.__tablename__}.rowid", Integer)
            compared = compared.where(row.in_(own(select(row)).correlate(None)))
        else:
            compared = own(compared)
        result = Matches()
        for item_id, named, has_it in await self._session.execute(compared):
            if item_id is not None:
                result.prepared += 1
                result.named = named
                if has_it:
                    result.items.add(item_id)
        return result

    @property
    def _is_sqlite(self) -> bool:
        return self._session.get_bind().dialect.name == "sqlite"

    def _has(self, text: SQLColumnExpression[str], needle: str) -> ColumnElement[bool]:
        place = func.instr(text, needle) if self._is_sqlite else func.strpos(text, needle)
        return place > 0

    async def published(self) -> list[PublishedVersion]:
        """Return what the current cycles froze, in a fixed order.

        A task that went back to draft, or was archived, has no list to search; a completed one
        still has its own.
        """
        rows = await self._session.execute(
            select(
                Task.id,
                TaskConfigVersion.id,
                TaskRunCycle.dataset_version_id,
                TaskConfigVersion.config_payload,
            )
            .select_from(Task)
            .join(TaskRunCycle, TaskRunCycle.id == Task.current_run_cycle_id)
            .join(TaskConfigVersion, TaskConfigVersion.id == TaskRunCycle.config_version_id)
            .where(Task.archived_at.is_(None))
            .order_by(TaskConfigVersion.id)
        )
        return [PublishedVersion(*row) for row in rows]


class UnusedSearchTextRepository:
    """Finds and deletes the texts nobody can search by any more; never commits.

    Args:
        session: The daily job's sync session.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def unused(self) -> list[uuid.UUID]:
        """Return the versions with texts that no open task uses, in a fixed order.

        A task uses what its current cycle froze and the settings it has now. A version that is
        no longer used never is again: every save makes a new one.
        """
        version = TaskConfigVersion
        used = (
            select(Task.id)
            .outerjoin(TaskRunCycle, TaskRunCycle.id == Task.current_run_cycle_id)
            .where(
                Task.id == version.task_id,
                Task.archived_at.is_(None),
                or_(
                    Task.current_config_version_id == version.id,
                    TaskRunCycle.config_version_id == version.id,
                ),
            )
        )
        stored = select(TaskItemSearchText.config_version_id).where(
            TaskItemSearchText.config_version_id == version.id
        )
        return list(
            self._session.scalars(
                select(version.id).where(exists(stored), ~exists(used)).order_by(version.id)
            )
        )

    def delete_some(self, config_version_id: uuid.UUID, limit: int) -> int:
        """Delete at most ``limit`` texts of a version; return how many there were."""
        text = TaskItemSearchText
        items = list(
            self._session.scalars(
                select(text.dataset_item_id)
                .where(text.config_version_id == config_version_id)
                .limit(limit)
            )
        )
        if items:
            self._session.execute(
                delete(text)
                .where(text.config_version_id == config_version_id, text.dataset_item_id.in_(items))
                .execution_options(synchronize_session=False)
            )
        return len(items)
