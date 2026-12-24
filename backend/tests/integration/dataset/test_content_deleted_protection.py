"""What the database itself lets happen to a version whose content goes (#1295, D1).

The program looks at the same four conditions before it deletes anything. These tests go round it,
straight to the tables, on either database.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import pytest
from sqlalchemy import Executable, delete, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from tests.conftest import TEST_DATABASE_URL
from tests.factories.tasks import add_task
from tests.integration.dataset_rows import (
    DIGEST,
    SALT,
    WHEN,
    DatasetRows,
    Replaced,
    batch_row,
    bind,
    content_deleted,
    item_row,
    private_row,
    read_rows,
    version_row,
    write_cycle,
    write_replaced,
    write_user,
    write_version,
)

pytestmark = pytest.mark.integration

LATER = WHEN.replace(year=2027)
REFUSED = "a sealed dataset version never changes"
CONSTRAINT = "ck_dataset_version_sealed_fields_together"


async def _run(engine: AsyncEngine, *statements: Executable) -> None:
    async with engine.begin() as conn:
        for statement in statements:
            await conn.execute(statement)


async def _refuse(engine: AsyncEngine, *statements: Executable, match: str = REFUSED) -> None:
    before = await read_rows(engine)
    with pytest.raises(IntegrityError, match=match):
        await _run(engine, *statements)
    assert await read_rows(engine) == before


def _rows_of(old: DatasetRows) -> list[Executable]:
    """Return the statements that delete what is below a version, from the bottom up."""
    return [
        delete(DatasetItemPrivate).where(DatasetItemPrivate.dataset_item_id == old.item_id),
        delete(DatasetItem).where(DatasetItem.dataset_import_batch_id == old.batch_id),
        delete(DatasetImportBatch).where(DatasetImportBatch.id == old.batch_id),
    ]


async def test_a_replaced_version_nobody_used_may_lose_its_content(
    dataset_engine: AsyncEngine,
) -> None:
    """Scenario: 資料庫只放行符合條件的刪除: the one that goes through."""
    made = await write_replaced(dataset_engine, "replaced@example.test")

    await _run(dataset_engine, content_deleted(made.old.version_id), *_rows_of(made.old))

    async with dataset_engine.connect() as conn:
        columns = (
            DatasetVersion.state,
            DatasetVersion.content_digest,
            DatasetVersion.digest_salt,
            DatasetVersion.version_no,
            DatasetVersion.imported_by_user_id,
        )
        left = await conn.execute(select(*columns).order_by(DatasetVersion.version_no))
        assert [tuple(row) for row in left] == [
            ("content_deleted", None, None, 1, made.old.user_id),
            ("sealed", DIGEST, SALT, 2, made.old.user_id),
        ]
        assert (await conn.scalars(select(DatasetImportBatch.id))).all() == [made.new.batch_id]


# --- 少一個條件就不放行 -------------------------------------------------------------------

type World = Callable[[AsyncEngine], Awaitable[uuid.UUID]]
"""Writes a version that misses exactly one condition and returns it."""


async def _not_replaced(engine: AsyncEngine) -> uuid.UUID:
    user_id = await write_user(engine, "alone@example.test")
    return (await write_version(engine, user_id, sealed=True)).version_id


async def _successor_not_bound(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "unbound@example.test")
    async with async_sessionmaker(engine)() as db:
        await bind(db, made.task_id, None)
    return made.old.version_id


async def _another_dataset_bound(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "elsewhere@example.test")
    other = await write_version(engine, made.old.user_id, sealed=True, version_no=3)
    async with async_sessionmaker(engine)() as db:
        await bind(db, made.task_id, other.version_id)
    return made.old.version_id


async def _still_bound(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "bound@example.test")
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        second = await add_task(db, created_by=made.old.user_id)
        await bind(db, second.id, made.old.version_id)
    return made.old.version_id


async def _only_an_older_one_bound(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "older@example.test")
    async with async_sessionmaker(engine)() as db:
        await bind(db, made.task_id, made.old.version_id)
    return made.new.version_id


async def _open_cycle(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "open@example.test")
    await write_cycle(engine, made.task_id, made.old.version_id)
    return made.old.version_id


async def _closed_cycle(engine: AsyncEngine) -> uuid.UUID:
    made = await write_replaced(engine, "closed@example.test")
    await write_cycle(engine, made.task_id, made.old.version_id, closed=True)
    return made.old.version_id


async def _draft(engine: AsyncEngine) -> uuid.UUID:
    """A draft with a number below that of the bound version, so only its state is wrong."""
    made = await write_replaced(engine, "draft@example.test")
    of_dataset: dict[str, Any] = {"dataset_id": made.old.dataset_id}
    newest = await write_version(engine, made.old.user_id, sealed=True, version_no=4, **of_dataset)
    async with async_sessionmaker(engine)() as db:
        await bind(db, made.task_id, newest.version_id)
    return (await write_version(engine, made.old.user_id, version_no=3, **of_dataset)).version_id


MISSING: dict[str, World] = {
    "it was not replaced": _not_replaced,
    "no task is bound to the successor": _successor_not_bound,
    "the task is bound to another dataset": _another_dataset_bound,
    "a task is still bound to it": _still_bound,
    "only an older version is bound": _only_an_older_one_bound,
    "an open round uses it": _open_cycle,
    "a closed round used it": _closed_cycle,
    "it is a draft": _draft,
}


@pytest.mark.parametrize("world", MISSING.values(), ids=MISSING.keys())
async def test_a_version_that_misses_a_condition_keeps_its_content(
    dataset_engine: AsyncEngine, world: World
) -> None:
    """Scenario: 資料庫只放行符合條件的刪除: the ones that do not."""
    version_id = await world(dataset_engine)

    await _refuse(dataset_engine, content_deleted(version_id))


@pytest.mark.parametrize(
    ("changes", "match"),
    [
        ({"version_no": 9}, REFUSED),
        ({"parent_version_id": "itself"}, REFUSED),
        ({"imported_by_user_id": "another"}, REFUSED),
        ({"created_at": LATER}, REFUSED),
        ({"sealed_at": LATER}, REFUSED),
        ({"sealed_at": None}, REFUSED),
        ({"id": uuid.UUID(int=1295)}, REFUSED),
        ({"dataset_id": uuid.UUID(int=1295)}, REFUSED),
        ({"content_digest": DIGEST}, CONSTRAINT),
        ({"digest_salt": SALT}, CONSTRAINT),
        ({"content_deleted_at": None}, CONSTRAINT),
    ],
    ids=str,
)
async def test_nothing_else_changes_on_the_way(
    dataset_engine: AsyncEngine, changes: dict[str, Any], match: str
) -> None:
    """Scenario: 資料庫只放行符合條件的刪除, 同時改了別的欄."""
    made = await write_replaced(dataset_engine, "changes@example.test")
    other = await write_user(dataset_engine, "another@example.test")
    named = {"itself": made.new.version_id, "another": other}
    values = {
        key: named.get(value, value) if isinstance(value, str) else value
        for key, value in changes.items()
    }

    await _refuse(dataset_engine, content_deleted(made.old.version_id, **values), match=match)


@pytest.mark.parametrize("which", range(3), ids=["private rows", "items", "batches"])
async def test_the_content_does_not_go_without_the_state(
    dataset_engine: AsyncEngine, which: int
) -> None:
    """Scenario: 不改狀態就不能刪底下的東西."""
    made = await write_replaced(dataset_engine, "rows@example.test")

    await _refuse(dataset_engine, _rows_of(made.old)[which])


# --- 之後什麼都不能再改 -------------------------------------------------------------------


async def _deleted(engine: AsyncEngine) -> Replaced:
    made = await write_replaced(engine, "deleted@example.test")
    await _run(engine, content_deleted(made.old.version_id), *_rows_of(made.old))
    return made


def _of(made: Replaced) -> Any:
    return DatasetVersion.id == made.old.version_id


SEALED = {
    "state": "sealed",
    "content_digest": DIGEST,
    "digest_salt": SALT,
    "content_deleted_at": None,
}
AFTERWARDS: dict[str, Callable[[Replaced], Executable]] = {
    "seal it again": lambda made: update(DatasetVersion).where(_of(made)).values(SEALED),
    "make it a draft": lambda made: (
        update(DatasetVersion)
        .where(_of(made))
        .values({**SEALED, "state": "draft", "content_digest": None, "sealed_at": None})
    ),
    "delete it again": lambda made: content_deleted(made.old.version_id),
    "change its number": lambda made: update(DatasetVersion).where(_of(made)).values(version_no=9),
    "change when": lambda made: (
        update(DatasetVersion).where(_of(made)).values(content_deleted_at=LATER)
    ),
    "delete the record": lambda made: delete(DatasetVersion).where(_of(made)),
    "add a batch": lambda made: insert(DatasetImportBatch).values(
        batch_row(made.old.version_id, made.old.user_id)
    ),
    "insert one without content": lambda made: insert(DatasetVersion).values(
        version_row(
            made.old.dataset_id,
            made.old.user_id,
            version_no=3,
            state="content_deleted",
            digest_salt=None,
            sealed_at=LATER,
            content_deleted_at=LATER,
        )
    ),
}


def _replace(**same: Any) -> Callable[[Replaced], Executable]:
    """Return an insert that takes the place of the version through one of its keys."""
    return lambda made: (
        insert(DatasetVersion)
        .prefix_with("OR REPLACE")
        .values(version_row(made.old.dataset_id, made.old.user_id, **same))
    )


if TEST_DATABASE_URL is None:  # Only SQLite has this statement.
    AFTERWARDS |= {
        "replace it by its number": _replace(),
        "replace it by its identifier": lambda made: _replace(id=made.old.version_id, version_no=3)(
            made
        ),
    }


@pytest.mark.parametrize("change", AFTERWARDS.values(), ids=AFTERWARDS.keys())
async def test_a_version_without_content_never_changes_again(
    dataset_engine: AsyncEngine, change: Callable[[Replaced], Executable]
) -> None:
    """Scenario: 內容已刪除之後不能再改."""
    made = await _deleted(dataset_engine)

    await _refuse(dataset_engine, change(made))


async def test_nothing_is_added_or_changed_below_while_the_content_goes(
    dataset_engine: AsyncEngine,
) -> None:
    """Between the change of the state and the commit rows may only be deleted."""
    made = await write_replaced(dataset_engine, "between@example.test")
    first = content_deleted(made.old.version_id)

    for write in (
        insert(DatasetItem).values(item_row(made.old.batch_id, source_row_no=3)),
        insert(DatasetItemPrivate).values(private_row(made.old.bare_item_id)),
        insert(DatasetImportBatch).values(
            batch_row(made.old.version_id, made.old.user_id, source_ordinal=2)
        ),
        update(DatasetItem).where(DatasetItem.id == made.old.item_id).values(public_payload={}),
    ):
        await _refuse(dataset_engine, first, write)
