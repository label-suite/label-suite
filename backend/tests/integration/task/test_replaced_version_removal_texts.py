"""The search texts of a replaced version go first, some at a time (#1295; clarification P12).

A version near the limits has 200,000 of them. Together with the items they would hold the one
write lock of SQLite for most of a minute, so they go in transactions of their own. They are made
from the content and can be made again, which is why a version may be without them.
"""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service import dataset_removal
from tests.support.dataset_change import Draft, create_draft
from tests.support.publications import ReadyTask, add_team, published
from tests.support.search_texts import prepare_search_texts
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in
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
    """Yield the deletions of a worker that takes the texts of two records at a time."""
    monkeypatch.setattr(dataset_removal, "_RECORDS_AT_ONCE", 2)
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
