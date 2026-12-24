"""The search texts of a replaced version go first, some at a time (#1295; clarification P12).

A version near the limits has 200,000 of them. Together with the items they would hold the one
write lock of SQLite for most of a minute, so they go in transactions of their own. They are made
from the content and can be made again, which is why a version may be without them.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import Engine, event
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskConfigVersion
from app.modules.task.service import dataset_removal
from app.modules.task.service.search_texts import SearchTextWriter
from tests.support.dataset_change import Draft, create_draft
from tests.support.publications import ReadyTask, add_team, published
from tests.support.search_texts import prepare_search_texts, source_of
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in, stored_task
from tests.support.task_settings import basic_info_path
from tests.support.trial_rounds import close_current_cycle
from tests.support.version_removal import (
    Below,
    Removals,
    Version,
    below,
    deletions,
    removals,
    stopped,
    version_row_of,
    versions_of,
)
from tests.support.write_points import write_faults

pytestmark = pytest.mark.integration

TEXTS = "DELETE FROM task_item_search_text"
FULL = Below(batches=1, items=5, protected=5, texts=5)


@pytest.fixture
async def worker(
    audit_db: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Removals]:
    """Yield the deletions of a worker that takes two texts at a time."""
    # nosemgrep: label-suite-test-self-mock-object -- T4 lower limit, 10,000 texts are too many
    monkeypatch.setattr(dataset_removal, "_TEXTS_AT_ONCE", 2)
    with removals(tmp_path) as running:
        yield running


@pytest.fixture
async def draft(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Draft:
    """Return a draft whose five records have their search texts."""
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [plain_file(5)])
    await prepare_search_texts(audit_db, draft.id)
    return draft


async def _replaced(db: AsyncSession, draft: Draft) -> Version:
    """Replace the files; return the version before, which still has everything."""
    response = await draft.replace([], [plain_file(3)])
    assert response.status_code == 200, response.text
    old = (await versions_of(db, draft.id))[0]
    assert await below(db, old.id) == FULL
    return old


async def test_the_texts_of_a_version_that_stays_stay(
    draft: Draft, audit_db: AsyncSession, worker: Removals
) -> None:
    """A version a round used and one a task is bound to lose nothing, not even for a moment."""
    [bound] = await versions_of(audit_db, draft.id)
    assert (await worker.remove(bound.id)).result == "kept"
    assert await below(audit_db, bound.id) == FULL

    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    await published(ReadyTask(draft.id, draft.leader, team, roster))
    await close_current_cycle(audit_db, draft.id)
    used = await _replaced(audit_db, draft)

    with write_faults(worker.engine) as faults:
        assert (await worker.remove(used.id)).result == "kept"

    assert not [point for point in faults.points if point.startswith("DELETE")]
    assert await below(audit_db, used.id) == FULL


async def test_others_write_between_two_parts(
    draft: Draft, audit_db: AsyncSession, worker: Removals
) -> None:
    """Between two parts no lock is held, on SQLite neither; the version is whole meanwhile."""
    old = await _replaced(audit_db, draft)
    revision, body = await draft.section(name="Renamed meanwhile")
    del body["rowSource"]
    sent = {"revision": revision, **body, "acknowledgeResets": False}

    with stopped(worker.engine, TEXTS, number=2) as stop:
        removing = asyncio.create_task(worker.remove(old.id))
        await stop.reached()
        assert await below(audit_db, old.id) == Below(1, 5, 5, texts=3)
        async with asyncio.timeout(20):
            saved = await draft.leader.request(
                "PUT", basic_info_path(draft.id), csrf=True, json=sent
            )
        stop.go_on.set()
        outcome = await removing

    assert saved.status_code == 200, saved.text
    assert outcome.result == "deleted"
    assert (await below(audit_db, old.id)).is_empty


async def test_a_part_is_a_number_of_texts_and_not_of_records(
    draft: Draft, audit_db: AsyncSession, worker: Removals
) -> None:
    """Every settings version has a text of its own for a record, and all of them take time."""
    [first] = await versions_of(audit_db, draft.id)
    task = await stored_task(audit_db, draft.id)
    now = await audit_db.get_one(TaskConfigVersion, task.current_config_version_id)
    for number in (2, 3):
        other = TaskConfigVersion(
            id=uuid.uuid4(),
            task_id=draft.id,
            version_no=now.version_no + number,
            config_payload=now.config_payload,
            content_digest=str(number) * 64,
        )
        audit_db.add(other)
        await audit_db.commit()
        await SearchTextWriter(audit_db).fill(await source_of(audit_db, other.id, first.id))
    assert (await draft.replace([], [plain_file(3)])).status_code == 200
    assert (await below(audit_db, first.id)).texts == 15

    with _deleted_texts(worker.engine) as parts:
        assert (await worker.remove(first.id)).result == "deleted"

    assert sum(parts) == 15
    assert max(parts) == 2
    assert (await below(audit_db, first.id)).is_empty


@contextmanager
def _deleted_texts(engine: Engine) -> Iterator[list[int]]:
    """Collect how many texts each transaction deletes."""
    parts: list[int] = [0]

    def deleted(_conn: Any, cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith(TEXTS):
            parts[-1] += cursor.rowcount

    def committed(_conn: Any) -> None:
        parts.append(0)

    event.listen(engine, "after_cursor_execute", deleted)
    event.listen(engine, "commit", committed)
    try:
        yield parts
    finally:
        event.remove(engine, "after_cursor_execute", deleted)
        event.remove(engine, "commit", committed)


async def test_a_failure_after_the_texts_leaves_the_version_sealed(
    draft: Draft, audit_db: AsyncSession, worker: Removals
) -> None:
    """Scenario: 刪除途中失敗: everything but the texts is still there, and it can be done again."""
    old = await _replaced(audit_db, draft)
    before = await version_row_of(audit_db, old.id)
    # Where it fails, and how many texts are left then: what was committed stays gone.
    for fail_at, point, left in (
        (1, TEXTS, 5),
        (2, "COMMIT", 5),
        (3, TEXTS, 3),
        (5, "UPDATE dataset SET", 0),
    ):
        with write_faults(worker.engine) as faults:
            faults.arm(fail_at)
            with pytest.raises(DBAPIError):
                await worker.remove(old.id)
        assert faults.points[-1] == point
        assert await below(audit_db, old.id) == Below(1, 5, 5, texts=left)
        assert await version_row_of(audit_db, old.id) == before
        assert await deletions(audit_db, old.id) == []

    assert (await worker.remove(old.id)).result == "deleted"
    assert (await below(audit_db, old.id)).is_empty
    assert len(await deletions(audit_db, old.id)) == 1
    second = (await versions_of(audit_db, draft.id))[1]
    assert (await below(audit_db, second.id)).items == 3
