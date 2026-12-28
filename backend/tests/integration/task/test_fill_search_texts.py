"""The command that prepares what was published before publishing did it (annotator-list-view D7).

Spec annotation-list-search 「沒有備妥的可以補回來」「一個任務的資料有問題不擋住其他的」. The
command runs against the same test database as the app; that a list can be searched afterwards is
in ``test_annotation_item_search.py``.
"""

import io
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, delete, event
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import DatabaseSettings
from app.modules.task.models import Task, TaskConfigVersion, TaskItemSearchText
from app.modules.task.statuses import TaskStatus
from app.scripts.fill_search_texts import run
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.factories.datasets import source_file
from tests.factories.tasks import DEFAULT_CONFIG, add_task
from tests.integration.conftest import CLOSED_LOCAL_PORT
from tests.support.annotation_list import set_task
from tests.support.bound_dataset import BoundDataset, write_dataset
from tests.support.public_items import store_public_text
from tests.support.search_texts import prepare_search_texts, stored_texts
from tests.support.task_list import stored_task
from tests.support.trial_rounds import ENDED, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

CONFIG = {**DEFAULT_CONFIG, "field_role_map": {"text": "input", "CANARY-label": "output"}}


async def _run(
    tmp_path: Path, *args: str, settings: DatabaseSettings | None = None
) -> tuple[int, list[str], str]:
    out, err = io.StringIO(), io.StringIO()
    code = await run(
        args, stdout=out, stderr=err, settings=settings or make_test_database_settings(tmp_path)
    )
    printed = out.getvalue() + err.getvalue()
    assert "CANARY" not in printed
    return code, out.getvalue().splitlines(), err.getvalue()


@dataclass(frozen=True)
class Published:
    """A task that was published before its texts were prepared."""

    task_id: uuid.UUID
    version: uuid.UUID
    dataset: BoundDataset


async def _published(
    db: AsyncSession,
    status: TaskStatus = "dry_run_in_progress",
    *,
    rows: int = 5,
    sealed: bool = True,
) -> Published:
    user = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)
    task = await add_task(db, created_by=user.id, name="CANARY-task", config=CONFIG)
    records = [{"text": f"CANARY-text {n}", "CANARY-label": "CANARY-y"} for n in range(rows)]
    files = [source_file(records, public=["text", "CANARY-label"])]
    dataset = await write_dataset(db, user.id, files=files, sealed=sealed)
    await set_task(db, task.id, dataset_version_id=dataset.version_id)
    await add_trial_round(db, task.id)
    await set_task(db, task.id, status=status)
    return Published(task.id, task.current_config_version_id, dataset)


async def _publish_again(db: AsyncSession, task: Published) -> uuid.UUID:
    """Send the task back to draft, change its settings and publish it; return the new version."""
    await close_current_cycle(db, task.task_id)
    row = await db.get_one(Task, task.task_id, populate_existing=True)
    version = uuid.uuid4()
    db.add(
        TaskConfigVersion(
            id=version,
            task_id=row.id,
            version_no=2,
            config_payload={**CONFIG, "list_title": "text"},
            content_digest="0" * 64,
        )
    )
    await db.flush()
    row.current_config_version_id = version
    await db.commit()
    await add_trial_round(db, row.id)
    return version


@contextmanager
def _connection_lost_at_write(number: int) -> Iterator[None]:
    """Let the ``number``-th write of texts, on any engine, fail like a lost connection."""
    seen = 0

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        nonlocal seen
        if statement.startswith("INSERT INTO task_item_search_text"):
            seen += 1
            if seen == number:
                raise ConnectionResetError("CANARY-host")

    event.listen(Engine, "before_cursor_execute", before)
    try:
        yield
    finally:
        event.remove(Engine, "before_cursor_execute", before)


async def _prepared(db: AsyncSession, *versions: uuid.UUID) -> list[int]:
    return [len(await stored_texts(db, version)) for version in versions]


async def test_what_is_missing_is_prepared_once(account_db: AsyncSession, tmp_path: Path) -> None:
    """Scenario: 沒有備妥的可以補回來."""
    trial = await _published(account_db, "dry_run_in_progress", rows=700)
    official = await _published(account_db, "official_run_in_progress", rows=700)
    completed = await _published(account_db, "completed")
    again = await _published(account_db)
    second = await _publish_again(account_db, again)
    archived = await _published(account_db)
    leader = (await stored_task(account_db, archived.task_id)).created_by_user_id
    await set_task(account_db, archived.task_id, archived_at=ENDED, archived_by_user_id=leader)
    wanted = {
        trial.version: trial.dataset,
        official.version: official.dataset,
        completed.version: completed.dataset,
        second: again.dataset,
    }

    with _connection_lost_at_write(3):
        code, before, error = await _run(tmp_path)
    assert (code, error) == (
        1,
        "fill_search_texts: the database failed, excType=ConnectionResetError\n",
    )
    half = sum(await _prepared(account_db, *wanted))
    assert 0 < half < 1_410

    code, lines, error = await _run(tmp_path)
    assert (code, error) == (0, "")
    assert len(before) + len(lines) == 4
    assert sum(int(line.rpartition("=")[2]) for line in lines) == 1_410 - half
    for version, dataset in wanted.items():
        texts = await stored_texts(account_db, version)
        assert set(texts) == set(dataset.items)
        assert all(text.startswith("canary-text ") for text, _, _ in texts.values())
    assert await _prepared(account_db, again.version, archived.version) == [0, 0]

    assert await _run(tmp_path) == (0, [], "")


async def test_the_command_makes_what_publishing_makes(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    task = await _published(account_db)
    await _run(tmp_path)
    texts = await stored_texts(account_db, task.version)

    await account_db.execute(delete(TaskItemSearchText))
    await prepare_search_texts(account_db, task.task_id)

    assert await stored_texts(account_db, task.version) == texts


async def test_texts_of_a_file_that_was_replaced_do_not_count(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """The program before this one keeps the settings version when a file is replaced. As many
    texts as there are items then say nothing: they are those of the file before."""
    task = await _published(account_db)
    await _run(tmp_path)
    leader = (await stored_task(account_db, task.task_id)).created_by_user_id
    await close_current_cycle(account_db, task.task_id)
    records = [{"text": f"CANARY-later {n}"} for n in range(5)]
    later = await write_dataset(account_db, leader, files=[source_file(records, public=["text"])])
    await set_task(account_db, task.task_id, dataset_version_id=later.version_id)
    await add_trial_round(account_db, task.task_id)

    code, lines, error = await _run(tmp_path)

    assert (code, lines, error) == (0, [f"searchTexts={task.version} items=5"], "")
    texts = await stored_texts(account_db, task.version)
    assert set(texts) == set(later.items)
    assert all(text.startswith("canary-later") for text, _, _ in texts.values())
    assert await _run(tmp_path) == (0, [], "")


async def test_one_task_with_broken_data_does_not_stop_the_others(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 一個任務的資料有問題不擋住其他的."""
    tasks = [await _published(account_db, sealed=False) for _ in range(3)]
    broken = sorted(tasks, key=lambda task: task.version.bytes)[1]
    await store_public_text(account_db, broken.dataset.items[2], "731977")

    code, lines, error = await _run(tmp_path)

    assert code == 0
    good = [task.version for task in tasks if task is not broken]
    assert {line.removeprefix("searchTexts=") for line in lines} == {f"{v} items=5" for v in good}
    assert error == f"searchTexts={broken.version} excType=TypeError\n"
    assert await _prepared(account_db, *good) == [5, 5]
    assert await _prepared(account_db, broken.version) != [5]
    # The next start of the platform tries again and still does not stop.
    assert await _run(tmp_path) == (0, [], error)


async def test_an_unreachable_database_is_no_success(tmp_path: Path) -> None:
    url = f"postgresql+asyncpg://nobody:CANARY-password@127.0.0.1:{CLOSED_LOCAL_PORT}/none"

    code, lines, error = await _run(
        tmp_path, settings=DatabaseSettings(database_url=url, sqlite_path=tmp_path / "x.db")
    )

    assert (code, lines) == (1, [])
    assert error.startswith("fill_search_texts: the database failed, excType=")
    assert "127.0.0.1" not in error


async def test_it_takes_no_arguments(tmp_path: Path) -> None:
    assert await _run(tmp_path, "CANARY-argument") == (
        2,
        [],
        "fill_search_texts: takes no arguments\n",
    )
