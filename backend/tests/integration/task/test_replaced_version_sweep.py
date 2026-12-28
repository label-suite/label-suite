"""The daily run that deletes the content of what was left (#1295; spec
dataset-version "每日清理補刪舊版本"). It is found among the registered daily
jobs and runs on the app's own worker settings.
"""

import logging
import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetVersion
from app.modules.task.service import REMOVAL_LOGGER_NAME, RemovalSweepOutcome
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, dataset_files
from tests.support.publications import ReadyTask, add_team, published
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in, stored_task, user_id_of
from tests.support.trial_rounds import close_current_cycle
from tests.support.version_removal import (
    Removals,
    Version,
    below,
    deletions,
    jobs_run_here,
    removals,
    run_daily,
    undeletable,
    version_row_of,
    versions_of,
)

pytestmark = pytest.mark.integration


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


@pytest.fixture
async def worker(audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[Removals]:
    with removals(tmp_path) as running:
        yield running


async def _replaced(db: AsyncSession, leader: Browser, rows: int = 2) -> tuple[Draft, Version]:
    """Return a draft whose files were replaced while no job ran, and its first version."""
    draft = await create_draft(leader, [plain_file(rows)])
    await _replace(draft)
    return draft, (await versions_of(db, draft.id))[0]


async def _replace(draft: Draft) -> None:
    response = await draft.replace([], [plain_file(4)])
    assert response.status_code == 200, response.text


def _lines(caplog: pytest.LogCaptureFixture) -> list[tuple[str, str]]:
    found = [each for each in caplog.records if each.name == REMOVAL_LOGGER_NAME]
    return [(each.levelname, each.getMessage()) for each in found]


@pytest.mark.parametrize("left", ["a file could not be deleted", "it was replaced long ago"])
async def test_the_daily_run_removes_what_was_left(
    leader: Browser,
    app: FastAPI,
    audit_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    left: str,
) -> None:
    """[05-03-S74] Scenario: 沒刪成功的舊版本由每日清理補刪."""
    if left == "a file could not be deleted":
        draft = await create_draft(leader, [plain_file()])
        [old] = await versions_of(audit_db, draft.id)
        with undeletable(tmp_path, dataset_files(tmp_path / "uploads")), jobs_run_here(app):
            await _replace(draft)
    else:  # Nothing was sent then, and nobody had written down who imported it.
        draft, old = await _replaced(audit_db, leader)
    second = (await versions_of(audit_db, draft.id))[1]
    new = await version_row_of(audit_db, second.id), await below(audit_db, second.id)
    assert not (await below(audit_db, old.id)).is_empty
    caplog.set_level(logging.INFO)
    caplog.clear()

    await run_daily(app)

    assert _lines(caplog) == [
        ("INFO", "datasetRemovalSweep deleted=1 kept=0 failed=0 complete=true")
    ]
    assert (await versions_of(audit_db, draft.id))[0].state == "content_deleted"
    assert (await below(audit_db, old.id)).is_empty
    assert len(await deletions(audit_db, old.id)) == 1
    assert len(dataset_files(tmp_path / "uploads")) == 1
    assert (await stored_task(audit_db, draft.id)).dataset_version_id == second.id
    assert (await version_row_of(audit_db, second.id), await below(audit_db, second.id)) == new


async def test_the_daily_run_touches_no_other_version(
    leader: Browser, app: FastAPI, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 每日清理不碰其他版本: used, bound, replaced by one nobody is bound to, a draft."""
    used = await create_draft(leader, [plain_file()])
    team, roster = await add_team(audit_db, used.id, annotators=2, reviewers=1, arbiters=1)
    await published(ReadyTask(used.id, leader, team, roster))
    await close_current_cycle(audit_db, used.id)
    await _replace(used)
    await create_draft(leader, [plain_file()])
    unbound, first = await _replaced(audit_db, leader)
    leader_id = await user_id_of(audit_db, "leader@example.com")
    task = await stored_task(audit_db, unbound.id)
    task.dataset_version_id = None
    audit_db.add(
        DatasetVersion(
            dataset_id=first.dataset_id,
            version_no=3,
            parent_version_id=first.id,
            state="draft",
            digest_salt="0" * 64,
            imported_by_user_id=leader_id,
        )
    )
    await audit_db.commit()
    before = await _everything(audit_db), dataset_files(tmp_path / "uploads")

    await run_daily(app)

    assert (await _everything(audit_db), dataset_files(tmp_path / "uploads")) == before


async def _everything(db: AsyncSession) -> list[tuple[object, ...]]:
    await db.rollback()
    ids = (await db.scalars(select(DatasetVersion.id).order_by(DatasetVersion.id))).all()
    return [
        (await version_row_of(db, each), await below(db, each), await deletions(db, each))
        for each in ids
    ]


async def _one_version(worker: Removals, start: uuid.UUID) -> RemovalSweepOutcome:
    """Run from ``start`` with the time for one version: the second is due after 200 seconds."""
    seconds = iter((0.0, 0.0, 200.0))
    return await worker.run(lambda service: service.sweep(start), timer=lambda: next(seconds))


async def test_one_that_always_fails_does_not_keep_the_others_waiting(
    leader: Browser, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """Scenario: 一直失敗的版本不擋住別人: there is only time for one version a run."""
    contents = {}
    for rows in (2, 3, 4):
        _, version = await _replaced(audit_db, leader, rows)
        contents[version.id] = plain_file(rows).content
    stuck, *others = sorted(contents)
    files = {
        path for path in dataset_files(tmp_path / "uploads") if path.read_bytes() == contents[stuck]
    }

    outcomes: list[RemovalSweepOutcome] = []
    with undeletable(tmp_path, files):
        for start in (uuid.UUID(int=0), stuck, others[0]):
            outcomes.append(await _one_version(worker, start))

    assert outcomes == [
        RemovalSweepOutcome(0, 0, 1, complete=False),
        RemovalSweepOutcome(1, 0, 0, complete=False),
        RemovalSweepOutcome(1, 0, 0, complete=False),
    ]
    states = {each: (await version_row_of(audit_db, each))["state"] for each in contents}
    assert states == {
        stuck: "sealed",
        others[0]: "content_deleted",
        others[1]: "content_deleted",
    }


async def test_a_failure_makes_the_line_a_warning(
    leader: Browser,
    app: FastAPI,
    audit_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 一直失敗的版本不擋住別人: the line of the run."""
    draft = await create_draft(leader, [plain_file()])
    files = dataset_files(tmp_path / "uploads")
    await _replace(draft)
    caplog.set_level(logging.INFO)
    caplog.clear()

    with undeletable(tmp_path, files):
        await run_daily(app)

    assert _lines(caplog) == [
        ("WARNING", "datasetRemovalSweep deleted=0 kept=0 failed=1 complete=true")
    ]


async def test_a_second_run_has_nothing_to_do(
    leader: Browser,
    app: FastAPI,
    audit_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 沒有東西要刪."""
    _, old = await _replaced(audit_db, leader)
    await run_daily(app)
    caplog.set_level(logging.INFO)
    caplog.clear()

    await run_daily(app)

    assert _lines(caplog) == [
        ("INFO", "datasetRemovalSweep deleted=0 kept=0 failed=0 complete=true")
    ]
    assert len(await deletions(audit_db, old.id)) == 1
