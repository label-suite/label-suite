"""The only module that may import the protected part of the dataset records (Hard Rule 6).

An import contract in ``pyproject.toml`` refuses every other importer of
``app.modules.dataset.models.private_items``. A method here that returns a protected value
serves the background scoring only; what a request uses writes the values or counts the rows.
"""

import uuid
from collections.abc import Iterator, Sequence
from datetime import datetime
from typing import TypedDict

from sqlalchemy import (
    Delete,
    Select,
    Text,
    Uuid,
    bindparam,
    case,
    cast,
    delete,
    func,
    insert,
    literal,
    select,
    type_coerce,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, aliased

from app.modules.dataset.models import DatasetImportBatch, DatasetItem
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.repository.json_text import JsonText, json_as_text
from app.modules.dataset.value_sets import DeclaredSplit

__all__ = [
    "MovedValue",
    "PrivateItemEraser",
    "PrivateItemRepository",
    "PrivateItemRow",
    "ProtectedItemReader",
]


class PrivateItemRow(TypedDict):
    """The protected part of one item to write; ``answer`` and ``other`` are JSON text."""

    item_id: uuid.UUID
    split: DeclaredSplit | None
    answer: str | None
    other: str | None


class MovedValue(TypedDict):
    """One value that stops being public; ``member`` is its JSON text, name and value."""

    item_id: uuid.UUID
    member: str


def _items_of(version_id: uuid.UUID) -> Select[uuid.UUID]:
    return (
        select(DatasetItem.id)
        .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
        .where(DatasetImportBatch.dataset_version_id == version_id)
    )


def _deletion(version_id: uuid.UUID) -> Delete:
    return delete(DatasetItemPrivate).where(
        DatasetItemPrivate.dataset_item_id.in_(_items_of(version_id))
    )


class PrivateItemRepository:
    """Writes and counts protected rows in the caller's transaction, without reading a value.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def add(self, rows: Sequence[PrivateItemRow], now: datetime) -> None:
        """Add the protected part of every given item with one statement."""
        statement = insert(DatasetItemPrivate).values(
            dataset_item_id=bindparam("item_id"),
            declared_split=bindparam("split"),
            hidden_answer=bindparam("answer", type_=JsonText()),
            protected_payload=bindparam("other", type_=JsonText()),
            created_at=now,
        )
        # On the connection: the session would first take every row through the ORM.
        connection = await self._db.connection()
        await connection.execute(statement, list(rows))

    async def counts(self, version_id: uuid.UUID) -> dict[uuid.UUID, int]:
        """Return how many protected rows each batch has, by their key alone."""
        rows = await self._db.execute(
            select(
                DatasetItem.dataset_import_batch_id, func.count(DatasetItemPrivate.dataset_item_id)
            )
            .join(DatasetItemPrivate, DatasetItemPrivate.dataset_item_id == DatasetItem.id)
            .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .group_by(DatasetItem.dataset_import_batch_id)
        )
        return {batch_id: count for batch_id, count in rows}

    async def copy_batch(self, source: uuid.UUID, target: uuid.UUID, now: datetime) -> None:
        """Copy the protected rows of one batch to the copies of its items, by row number.

        One statement inside the database: no value reaches the program.
        """
        old, new = aliased(DatasetItem), aliased(DatasetItem)
        await self._db.execute(
            insert(DatasetItemPrivate).from_select(
                [
                    "dataset_item_id",
                    "created_at",
                    "declared_split",
                    "hidden_answer",
                    "protected_payload",
                ],
                select(
                    new.id,
                    literal(now, DatasetItemPrivate.__table__.c.created_at.type),
                    DatasetItemPrivate.declared_split,
                    DatasetItemPrivate.hidden_answer,
                    DatasetItemPrivate.protected_payload,
                )
                .join(old, old.id == DatasetItemPrivate.dataset_item_id)
                .join(new, new.source_row_no == old.source_row_no)
                .where(
                    old.dataset_import_batch_id == source, new.dataset_import_batch_id == target
                ),
                include_defaults=False,
            )
        )

    async def add_moved(self, rows: Sequence[MovedValue]) -> None:
        """Put one more value in front of each item's other protected values.

        The existing ones are joined as text inside the statement and never read. No JSON
        function is used: on PostgreSQL it would go through ``jsonb``, which refuses
        ``U+0000`` and rewrites numbers.
        """
        table = DatasetItemPrivate.__table__
        existing = json_as_text(DatasetItemPrivate.protected_payload)
        member = bindparam("member", type_=Text())
        joined = case(
            (existing.is_(None), "{" + member + "}"),
            else_="{" + member + "," + func.substr(existing, 2, type_=Text()),
        )
        on_postgresql = self._db.get_bind().dialect.name == "postgresql"
        value = cast(joined, JsonText()) if on_postgresql else type_coerce(joined, JsonText())
        connection = await self._db.connection()
        await connection.execute(
            update(DatasetItemPrivate)
            .where(table.c.dataset_item_id == bindparam("target_id", type_=Uuid()))
            .values(protected_payload=value),
            [{"target_id": row["item_id"], "member": row["member"]} for row in rows],
        )

    async def delete_all(self, version_id: uuid.UUID) -> None:
        """Delete the protected rows of a draft."""
        await self._db.execute(_deletion(version_id))


class PrivateItemEraser:
    """Deletes the protected rows of a version in a worker's transaction, reading none.

    Args:
        db: The worker's session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def delete_all(self, version_id: uuid.UUID) -> None:
        """Delete the protected rows of a version that is losing its content."""
        self._db.execute(_deletion(version_id).execution_options(synchronize_session=False))

    def rows_left(self, version_id: uuid.UUID) -> int:
        """Return how many protected rows the version still has, by their key alone."""
        count = select(func.count(DatasetItemPrivate.dataset_item_id)).where(
            DatasetItemPrivate.dataset_item_id.in_(_items_of(version_id))
        )
        return int(self._db.scalar(count) or 0)


_READ_AT_ONCE = 500
"""The most items one query reads; SQLite limits the parameters of a statement."""


class ProtectedItemReader:
    """Reads protected values, in a worker session, for ``service.scoring_access`` alone.

    Whether the caller may is decided there; each method selects one group of values only.

    Args:
        db: The worker's session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def answers(
        self, item_ids: Sequence[uuid.UUID]
    ) -> Iterator[tuple[uuid.UUID, str | None, str | None]]:
        """Yield each item with its split and its answer as JSON text."""
        table = DatasetItemPrivate
        for start in range(0, len(item_ids), _READ_AT_ONCE):
            rows = self._db.execute(
                select(
                    table.dataset_item_id,
                    table.declared_split,
                    json_as_text(table.hidden_answer),
                ).where(table.dataset_item_id.in_(item_ids[start : start + _READ_AT_ONCE]))
            )
            yield from rows.all()

    def other_values(self, item_ids: Sequence[uuid.UUID]) -> Iterator[tuple[uuid.UUID, str | None]]:
        """Yield each item with its other protected values as JSON text."""
        table = DatasetItemPrivate
        for start in range(0, len(item_ids), _READ_AT_ONCE):
            rows = self._db.execute(
                select(table.dataset_item_id, json_as_text(table.protected_payload)).where(
                    table.dataset_item_id.in_(item_ids[start : start + _READ_AT_ONCE])
                )
            )
            yield from rows.all()

    def source_refs(self, version_id: uuid.UUID) -> list[tuple[uuid.UUID, int, str]]:
        """Return each batch with its source order and restricted storage key."""
        rows = self._db.execute(
            select(
                DatasetImportBatch.id,
                DatasetImportBatch.source_ordinal,
                DatasetImportBatch.source_ref,
            )
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return [(batch_id, ordinal, ref) for batch_id, ordinal, ref in rows]
