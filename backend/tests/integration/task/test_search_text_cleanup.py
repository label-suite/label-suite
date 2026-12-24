"""The daily deletion of search texts nobody can use (annotator-list-view D4; spec
task-publication 「沒有人用的字每天清掉」)."""

import logging
import uuid
from collections.abc import Iterator
from itertools import count
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.models import Task, TaskConfigVersion
from app.modules.task.service import UnusedSearchTexts
from app.modules.task.tasks import PURGE_UNUSED_SEARCH_TEXTS_TASK
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.factories.tasks import DEFAULT_CONFIG, add_task
from tests.support.annotation_list import set_task
from tests.support.bound_dataset import bind_dataset
from tests.support.iaa import worker_app
from tests.support.search_texts import prepare_search_texts, stored_texts
from tests.support.trial_rounds import ENDED, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

CONFIG = {**DEFAULT_CONFIG, "field_role_map": {"text": "input"}}


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _task(db: AsyncSession, *, rows: int = 5) -> Task:
    """Return a published task whose texts are prepared."""
    user = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)
    task = await add_task(db, created_by=user.id, config=CONFIG)
    await bind_dataset(db, task.id, rows=rows)
    await add_trial_round(db, task.id)
    return await db.get_one(Task, task.id, populate_existing=True)


async def _new_settings(db: AsyncSession, task: Task, number: int) -> uuid.UUID:
    """Save other settings for the task and prepare them; return their version."""
    await db.refresh(task)
    version = uuid.uuid4()
    db.add(
        TaskConfigVersion(
            id=version,
            task_id=task.id,
            version_no=number,
            config_payload={**CONFIG, "list_title": f"title-{number}"},
            content_digest="0" * 64,
        )
    )
    await db.flush()
    task.current_config_version_id = version
    await db.commit()
    await prepare_search_texts(db, task.id)
    return version


async def _sizes(db: AsyncSession, *versions: uuid.UUID) -> list[int]:
    return [len(await stored_texts(db, version)) for version in versions]


def _purge(app: LabelSuiteCelery) -> None:
    app.tasks[PURGE_UNUSED_SEARCH_TEXTS_TASK].apply().get()


async def test_only_what_no_list_uses_goes_and_only_once(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 沒有人用的字每天清掉."""
    # Frozen by the running cycle; then two sets of settings, the first never published.
    task = await _task(account_db)
    frozen = task.current_config_version_id
    never = await _new_settings(account_db, task, 2)
    now = await _new_settings(account_db, task, 3)
    # A cycle that was closed by going back to draft, and the one published after it.
    other = await _task(account_db)
    closed = other.current_config_version_id
    await close_current_cycle(account_db, other.id)
    second = await _new_settings(account_db, other, 2)
    await add_trial_round(account_db, other.id)
    archived = await _task(account_db)
    gone = archived.current_config_version_id
    await set_task(
        account_db,
        archived.id,
        archived_at=ENDED,
        archived_by_user_id=archived.created_by_user_id,
    )
    everything = (frozen, now, second, never, closed, gone)
    assert await _sizes(account_db, *everything) == [5] * 6

    with caplog.at_level(logging.INFO):
        _purge(worker)
        after = await _sizes(account_db, *everything)
        _purge(worker)

    assert after == [5, 5, 5, 0, 0, 0]
    assert await _sizes(account_db, *everything) == after
    lines = [r.getMessage() for r in caplog.records if r.name == "app.modules.task.search_texts"]
    assert lines == [
        "searchTextPurge deleted=15 complete=true",
        "searchTextPurge deleted=0 complete=true",
    ]


async def test_what_is_being_prepared_is_kept(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """A draft that is being published has its texts, but no run yet."""
    task = await _task(account_db)
    await close_current_cycle(account_db, task.id)
    version = task.current_config_version_id

    _purge(worker)

    assert await _sizes(account_db, version) == [5]


async def test_a_run_stops_when_its_time_is_up_and_the_next_one_goes_on(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    task = await _task(account_db, rows=2_100)
    old = task.current_config_version_id
    await close_current_cycle(account_db, task.id)
    now = await _new_settings(account_db, task, 2)
    # The clock is read at the start and before each batch: the third batch comes too late.
    seconds = count(0, 100)

    with worker_session(worker) as db:
        first = UnusedSearchTexts(db, timer=lambda: float(next(seconds))).purge()
    assert (first.deleted, first.complete) == (2_000, False)
    assert await _sizes(account_db, old, now) == [100, 2_100]

    with worker_session(worker) as db:
        second = UnusedSearchTexts(db).purge()
    assert (second.deleted, second.complete) == (100, True)
    assert await _sizes(account_db, old, now) == [0, 2_100]
