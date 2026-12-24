"""Preparing the texts of the list's search (annotator-list-view D2, D3; spec annotation-list-search
「搜尋的字沒有備妥時明白失敗」).

The datasets go through the real import. Every item must end up with exactly one text, whoever
writes it and however often somebody is interrupted.
"""

import asyncio
import json
import threading
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from typing import Any

import pytest
from sqlalchemy import Engine, event, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.task.item_summary import SearchEntry
from app.modules.task.models import Task
from app.modules.task.service import item_texts
from app.modules.task.service.search_texts import SearchTextSource, SearchTextWriter
from tests.factories.accounts import add_user
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import DEFAULT_CONFIG, add_task
from tests.support.bound_dataset import BoundDataset, write_dataset
from tests.support.pause import Pause
from tests.support.public_items import store_public_text
from tests.support.search_texts import source_of, stored_texts

pytestmark = pytest.mark.integration

ROLES = {"text": "input", "label": "output", "source": "evidence"}


def _file(rows: int) -> SourceFile:
    records = [
        {"text": f"Text {n}", "label": "CANARY-label", "source": "CANARY-source", "memo": "CANARY"}
        for n in range(1, rows + 1)
    ]
    return source_file(records, public=["text", "label", "source", "memo"])


async def _source(
    db: AsyncSession, files: Sequence[SourceFile], *, sealed: bool = True, **config: Any
) -> tuple[SearchTextSource, BoundDataset]:
    """Write a dataset and a draft bound to it, whose texts were never prepared."""
    user = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)
    dataset = await write_dataset(db, user.id, files=files, sealed=sealed)
    task = await add_task(
        db, created_by=user.id, config={**DEFAULT_CONFIG, "field_role_map": ROLES, **config}
    )
    await db.execute(
        update(Task).where(Task.id == task.id).values(dataset_version_id=dataset.version_id)
    )
    await db.commit()
    return await source_of(db, task.current_config_version_id, dataset.version_id), dataset


@contextmanager
def _content_reads(engine: AsyncEngine) -> Iterator[list[int]]:
    """Collect how many records each statement that reads content asks for."""
    seen: list[int] = []

    def before(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if "dataset_item.public_payload" in statement and "SELECT" in statement:
            seen.append(len(parameters))

    sync: Engine = engine.sync_engine
    event.listen(sync, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(sync, "before_cursor_execute", before)


async def test_every_item_gets_one_text_with_only_what_may_be_found(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    source, dataset = await _source(account_db, [_file(130), _file(5)])
    writer = SearchTextWriter(account_db)
    assert not await writer.is_complete(source.config_version_id, dataset.items)

    assert await writer.fill(source) == 135

    texts = await stored_texts(account_db, source.config_version_id)
    numbers = [*range(1, 131), *range(1, 6)]
    assert texts == {
        item: (f"text {n}", None, None) for item, n in zip(dataset.items, numbers, strict=True)
    }
    assert await writer.is_complete(source.config_version_id, dataset.items)
    with _content_reads(migrated_engine) as reads:
        assert await writer.fill(source) == 0
    assert reads == []
    assert await stored_texts(account_db, source.config_version_id) == texts


async def test_a_title_an_id_and_a_count_are_prepared_too(account_db: AsyncSession) -> None:
    records = [
        {"id": "A-1", "text": [1, 2], "source": "Diary", "label": "CANARY"},
        {"id": 1.50, "text": "x", "source": "", "label": "CANARY"},
    ]
    file = source_file(
        json.dumps(records).replace("1.5,", "1.50,").encode(),
        public=["id", "text", "source", "label"],
    )
    source, dataset = await _source(account_db, [file], list_title="source")

    await SearchTextWriter(account_db).fill(source)

    texts = await stored_texts(account_db, source.config_version_id)
    assert [texts[item] for item in dataset.items] == [
        ("a-1\x1ediary", None, None),
        ("1.50\x1ex", None, None),
    ]


async def test_a_version_without_any_searched_column_has_empty_texts(
    account_db: AsyncSession,
) -> None:
    source, dataset = await _source(account_db, [_file(3)], field_role_map={"label": "output"})

    await SearchTextWriter(account_db).fill(source)

    assert await stored_texts(account_db, source.config_version_id) == dict.fromkeys(
        dataset.items, ("", None, None)
    )


async def test_what_was_committed_before_an_interruption_stays(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 備妥到一半中斷, the writer: the next run reads only what is missing."""
    source, _ = await _source(account_db, [_file(1_050)])
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)
    async with sessions() as db:
        reads = 0

        def stop(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
            nonlocal reads
            if "dataset_item.public_payload" in statement:
                reads += 1
                if reads == 40:
                    raise RuntimeError("the process ends")

        event.listen(migrated_engine.sync_engine, "before_cursor_execute", stop)
        try:
            with pytest.raises(RuntimeError, match="the process ends"):
                await SearchTextWriter(db).fill(source)
        finally:
            event.remove(migrated_engine.sync_engine, "before_cursor_execute", stop)
            await db.rollback()
    half = await stored_texts(account_db, source.config_version_id)
    assert len(half) == 500

    assert await SearchTextWriter(account_db).fill(source) == 550

    whole = await stored_texts(account_db, source.config_version_id)
    assert len(whole) == 1_050
    assert half.items() <= whole.items()


async def test_two_at_once_write_every_text_once(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 兩位負責人同時發布而且都要備妥, the writer: nobody fails because of the other."""
    source, dataset = await _source(account_db, [_file(1_050)])
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)

    async def fill() -> int:
        async with sessions() as db:
            return await SearchTextWriter(db).fill(source)

    async with asyncio.timeout(60):
        reads = await asyncio.gather(fill(), fill())

    assert all(500 <= read <= 1_050 for read in reads), reads
    texts = await stored_texts(account_db, source.config_version_id)
    assert set(texts) == set(dataset.items)


async def test_somebody_else_may_write_between_the_read_and_the_write(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """SQLite refuses to write from a state that is no longer the newest one."""
    source, _ = await _source(account_db, [_file(3)])
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)

    async with sessions() as db:
        with Pause(migrated_engine.sync_engine, "INSERT INTO task_item_search_text") as pause:
            filling = asyncio.create_task(SearchTextWriter(db).fill(source))
            async with asyncio.timeout(30):
                await pause.reached.wait()
            await add_user(account_db, email="meanwhile@example.com", plain=None)
            pause.go_on.set()
            assert await filling == 3

    assert len(await stored_texts(account_db, source.config_version_id)) == 3


async def test_a_record_that_cannot_be_read_is_a_fault_without_its_content(
    account_db: AsyncSession,
) -> None:
    """Data no import would store; nothing is left out quietly."""
    source, dataset = await _source(account_db, [_file(3)], sealed=False)
    await store_public_text(account_db, dataset.items[1], "731977")

    with pytest.raises(TypeError) as caught:
        await SearchTextWriter(account_db).fill(source)

    assert "731977" not in str(caught.value)
    await account_db.rollback()
    assert not await SearchTextWriter(account_db).is_complete(
        source.config_version_id, dataset.items
    )


async def test_others_are_answered_while_a_record_is_read(
    account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Making a text waits here for something only the event loop can do. On the loop itself it
    would wait in vain, and so would every other request of the process."""
    source, _ = await _source(account_db, [_file(3)])
    loop, answered = asyncio.get_running_loop(), threading.Event()
    waited: list[bool] = []
    make = item_texts.search_entry

    def slow(*args: Any, **more: Any) -> SearchEntry:
        answered.clear()
        loop.call_soon_threadsafe(answered.set)
        waited.append(answered.wait(timeout=5))
        return make(*args, **more)

    monkeypatch.setattr(item_texts, "search_entry", slow)
    await SearchTextWriter(account_db).fill(source)

    assert waited == [True] * 3
    assert len(await stored_texts(account_db, source.config_version_id)) == 3
