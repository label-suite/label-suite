"""The prepared texts a list is searched by (repository layer; B1, B5).

``task_item_search_text`` has one row per configuration version and dataset item. Nothing here
gives a text out: the rows are written and compared in the database, and a search only
gets to know which slots match.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, NamedTuple

from sqlalchemy import (
    CTE,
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
    tuple_,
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
    TaskRunItem,
)
from app.modules.task.repository.annotator_share import (
    own_slots,
    prepared_text,
    slot_is_named,
    submitted_when,
    with_place,
)
from app.modules.task.repository.slot_states import SlotState, join_slot_state, slot_state

__all__ = [
    "Asked",
    "Candidate",
    "PublishedVersion",
    "SearchTextRepository",
    "UnusedSearchTextRepository",
    "is_in_text",
    "is_sqlite",
    "prepared_text_has",
]


@dataclass(frozen=True, slots=True)
class PublishedVersion:
    """A configuration version that a list can be opened under now, and its dataset version."""

    task_id: uuid.UUID
    config_version_id: uuid.UUID
    dataset_version_id: uuid.UUID
    settings: Mapping[str, Any] = field(repr=False)


@dataclass(frozen=True, slots=True)
class Asked:
    """What to look for in a share, beside what only the caller can compare.

    Attributes:
        needle: From ``needle_of``; no character stands for others.
        words: The words of a summary that is a count, in the language of the page.
        states: The slot states that match whatever the text says.
        with_time: Whether every submitted item may match by its time.
        only: Only the items in this state, or ``None`` for all of them.
    """

    needle: str = field(repr=False)
    words: CountWords
    states: Collection[str]
    with_time: bool
    only: SlotState | None


class Candidate(NamedTuple):
    """An item that matches, may match by its time, or was not prepared.

    A share can have 200,000 of them, so its slot is left as the text the database gave.
    """

    slot: str
    submitted_at: datetime | None
    is_prepared: bool
    matches: bool


def is_sqlite(session: AsyncSession) -> bool:
    """Return whether the session's database is SQLite, where some reads are put differently."""
    return session.get_bind().dialect.name == "sqlite"


def is_in_text(
    session: AsyncSession, text: SQLColumnExpression[str], needle: str
) -> ColumnElement[bool]:
    """Return whether a text has the needle in it; no character of it stands for others."""
    place = func.instr(text, needle) if is_sqlite(session) else func.strpos(text, needle)
    return place > 0


def prepared_text_has(session: AsyncSession, needle: str, words: CountWords) -> ColumnElement[bool]:
    """Return whether a prepared text, or a count in the words of the page, has the needle in it."""
    text = TaskItemSearchText
    counted = cast(text.summary_count, String) + case(
        (and_(text.summary_count_kind == "items", text.summary_count == 1), words.one_item),
        (text.summary_count_kind == "items", words.items),
        (text.summary_count == 1, words.one_field),
        else_=words.fields,
    )
    return or_(
        is_in_text(session, text.search_text, needle),
        and_(text.summary_count.is_not(None), is_in_text(session, counted, needle)),
    )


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

    async def candidates(
        self, config_version_id: uuid.UUID, share: ShareKey, asked: Asked
    ) -> Sequence[Candidate]:
        """Return what may match in a share, in list order, and all of it that is not prepared.

        It goes through the caller's own slots and looks up the text of each, so that how long
        it takes says nothing about what others hold (``own_slots``). Each text is read once.

        Args:
            config_version_id: The version frozen for the run's cycle.
            share: Whose items; nobody else's are ever returned.
            asked: What is looked for.
        """
        text, slot = TaskItemSearchText, TaskAnnotationAssignment
        found: Select[Any] = with_place(select(slot).select_from(slot))
        named: ColumnElement[bool]
        has_it: ColumnElement[bool]
        wanted: ColumnElement[bool]
        if is_sqlite(self._session):
            compared = self._compared(config_version_id, share, asked)
            found = found.outerjoin(compared, compared.c.item == slot.dataset_item_id)
            named, has_it = compared.c.named, compared.c.has_it
        else:
            found = found.outerjoin(text, prepared_text(config_version_id))
            named = text.named_by_id.expression
            has_it = prepared_text_has(self._session, asked.needle, asked.words)
        state, place = slot_state(), cast(TaskRunItem.list_position, String)
        matches: ColumnElement[bool] = or_(
            has_it,
            state.in_(asked.states),
            and_(named.is_(False), is_in_text(self._session, place, asked.needle)),
        )
        wanted = or_(matches, submitted_when().is_not(None)) if asked.with_time else matches
        if asked.only is not None:
            wanted = and_(wanted, state == asked.only)
        rows = await self._session.execute(
            join_slot_state(found)
            .with_only_columns(
                cast(slot.id, String),
                submitted_when(),
                named.is_not(None),
                case((matches, True), else_=False),
            )
            .where(*own_slots([share]), or_(named.is_(None), wanted))
            .order_by(TaskRunItem.list_position)
        )
        return [Candidate(*row) for row in rows]

    def _compared(self, config_version_id: uuid.UUID, share: ShareKey, asked: Asked) -> CTE:
        """Compare the texts of a share on SQLite, in the order they are stored in.

        The key gives the rows of the texts without reading one, and SQLite sorts them for
        ``IN``. Reading them one by one in the order of the slots takes several times as long
        for a large share.
        """
        text, slot, excluded = TaskItemSearchText, TaskAnnotationAssignment, TaskAnnotationExclusion
        row = literal_column(f"{text.__tablename__}.rowid", Integer)
        rows = (
            select(row)
            .select_from(slot)
            .outerjoin(excluded, excluded.assignment_id == slot.id)
            .outerjoin(text, prepared_text(config_version_id))
            .where(*own_slots([share]))
        )
        return (
            select(
                text.dataset_item_id.label("item"),
                text.named_by_id.label("named"),
                prepared_text_has(self._session, asked.needle, asked.words).label("has_it"),
            )
            .where(row.in_(rows.correlate(None)))
            .cte("compared")
            .prefix_with("MATERIALIZED")
        )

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

    def delete_of(self, items: Select[uuid.UUID], limit: int) -> bool:
        """Delete at most ``limit`` texts of the items a query selects; return whether any was left.

        The limit counts the texts, of which an item has one for each settings version.

        Without one nothing is written, so no lock is asked for.
        """
        text = TaskItemSearchText
        key = tuple_(text.dataset_item_id, text.config_version_id)
        stored = select(text.dataset_item_id).where(text.dataset_item_id.in_(items)).limit(1)
        if self._session.scalar(stored) is None:
            return False
        self._session.rollback()
        self._session.execute(
            delete(text)
            .where(
                key.in_(
                    select(text.dataset_item_id, text.config_version_id)
                    .where(text.dataset_item_id.in_(items))
                    .limit(limit)
                )
            )
            .execution_options(synchronize_session=False)
        )
        return True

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
