"""A deletion that fails leaves a sealed version, and doing it again finishes it (#1295).

Spec dataset-version "刪除要嘛全部完成，要嘛版本仍是已定版". The database and the files fail at
their own boundary; nothing of the application is replaced.
"""

import logging
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_storage import UploadStorageError
from app.core.worker_db import WorkerDatabase
from app.modules.dataset.service import DatasetContentLeftError
from app.modules.task.service import REMOVAL_LOGGER_NAME
from tests.factories.datasets import CANARIES
from tests.support.dataset_change import Draft, Parts, create_draft, dataset_files
from tests.support.mail import PublishSpy
from tests.support.task_create_dataset import canary_request, plain_file
from tests.support.task_list import sign_in, stored_task
from tests.support.version_removal import (
    Removals,
    Version,
    below,
    deletions,
    jobs_run_here,
    removals,
    run_daily,
    version_row_of,
    versions_of,
)
from tests.support.write_points import write_faults

pytestmark = pytest.mark.integration


@pytest.fixture
async def worker(audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[Removals]:
    with removals(tmp_path) as running:
        yield running


@pytest.fixture
async def replaced(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> tuple[Draft, Version]:
    """Return a draft whose files were replaced, and its first version, with everything in it."""
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    files, roles = canary_request(3)
    draft = await create_draft(leader, files, fieldRoles=roles)
    response = await draft.replace([], [plain_file(2)], fieldRoles={"text": "input"})
    assert response.status_code == 200, response.text
    return draft, (await versions_of(audit_db, draft.id))[0]


async def _everything(db: AsyncSession, old: Version) -> tuple[Any, ...]:
    return await version_row_of(db, old.id), await below(db, old.id), await deletions(db, old.id)


async def _finishes(db: AsyncSession, worker: Removals, draft: Draft, old: Version) -> None:
    """Do it again, and see that it is all there is to do."""
    assert (await worker.remove(old.id)).result == "deleted"
    assert (await below(db, old.id)).is_empty
    assert len(await deletions(db, old.id)) == 1
    second = (await versions_of(db, draft.id))[1]
    assert (await stored_task(db, draft.id)).dataset_version_id == second.id


async def test_a_failure_of_any_write_undoes_the_deletion(
    replaced: tuple[Draft, Version], audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """Scenario: 刪除途中失敗: at every write and at the commit, once each."""
    draft, old = replaced
    before = await _everything(audit_db, old)
    files = dataset_files(tmp_path / "uploads")
    failed: list[str] = []

    with write_faults(worker.engine) as faults:
        while True:
            faults.arm(len(failed) + 1)
            try:
                await worker.remove(old.id)
            except DBAPIError:
                failed.append(faults.points[-1])
            else:
                break
            assert await _everything(audit_db, old) == before
            if failed[-1] != "COMMIT":
                assert dataset_files(tmp_path / "uploads") == files

    assert failed == [
        "UPDATE dataset SET",
        "UPDATE dataset_version SET",
        "DELETE FROM dataset_item_private",
        "DELETE FROM dataset_item",
        "DELETE FROM dataset_import_batch",
        "INSERT INTO audit_events",
        "COMMIT",
    ]
    assert (await below(audit_db, old.id)).is_empty
    assert len(await deletions(audit_db, old.id)) == 1
    assert (await stored_task(audit_db, draft.id)).dataset_version_id != old.id


async def test_a_file_that_cannot_be_deleted_undoes_the_deletion(
    replaced: tuple[Draft, Version], audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """Scenario: 刪除途中失敗, at the second file; the first one is gone and counts as deleted."""
    draft, old = replaced
    before = await _everything(audit_db, old)
    content = CANARIES["evidence"].encode()
    [document] = [
        path for path in dataset_files(tmp_path / "uploads") if path.read_bytes() == content
    ]
    # The storage does not follow a link, whoever put it there.
    directory, elsewhere = document.parent, tmp_path / "elsewhere"
    directory.rename(elsewhere)
    directory.symlink_to(elsewhere, target_is_directory=True)

    with pytest.raises(UploadStorageError):
        await worker.remove(old.id)

    assert await _everything(audit_db, old) == before
    assert (elsewhere / document.name).read_bytes() == content
    directory.unlink()
    elsewhere.rename(directory)
    left = dataset_files(tmp_path / "uploads")
    await _finishes(audit_db, worker, draft, old)
    assert left - dataset_files(tmp_path / "uploads") == {document}


@contextmanager
def _forgotten(engine: Engine, table: str) -> Iterator[None]:
    """Let the deletion from one table find no row."""

    def change(_c: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> Any:
        if statement.split()[:3] == ["DELETE", "FROM", table]:
            statement = statement.replace("WHERE", "WHERE 1 = 0 AND", 1)
        return statement, parameters

    event.listen(engine, "before_cursor_execute", change, retval=True)
    try:
        yield
    finally:
        event.remove(engine, "before_cursor_execute", change)


@pytest.mark.parametrize("table", ["dataset_item_private", "dataset_item", "dataset_import_batch"])
async def test_a_forgotten_row_undoes_the_removal(
    replaced: tuple[Draft, Version],
    audit_db: AsyncSession,
    worker: Removals,
    tmp_path: Path,
    table: str,
) -> None:
    """Scenario: 還有東西沒刪掉時整個退回.

    The database refuses to delete a row others point at; what nothing points at is counted.
    """
    draft, old = replaced
    before = await _everything(audit_db, old)
    files = dataset_files(tmp_path / "uploads")

    expected = DatasetContentLeftError if table == "dataset_import_batch" else DBAPIError
    with _forgotten(worker.engine, table), pytest.raises(expected):
        await worker.remove(old.id)

    assert await _everything(audit_db, old) == before
    assert dataset_files(tmp_path / "uploads") == files
    await _finishes(audit_db, worker, draft, old)


# --- 換檔不受影響 -------------------------------------------------------------------------


@pytest.mark.parametrize("trouble", ["the queue does not take it", "the deletion fails"])
async def test_the_change_succeeds_whatever_becomes_of_the_old_version(
    audit_client: httpx.AsyncClient,
    app: FastAPI,
    audit_db: AsyncSession,
    worker: Removals,
    caplog: pytest.LogCaptureFixture,
    trouble: str,
) -> None:
    """Scenario: 舊版本刪不掉時換檔照樣成功; the harness has no queue."""
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [plain_file()])
    usual = await create_draft(leader, [plain_file()])
    with jobs_run_here(app):
        succeeded = await usual.replace([], [plain_file(2)])
    [old] = await versions_of(audit_db, draft.id)
    caplog.set_level(logging.INFO)
    caplog.clear()

    if trouble == "the deletion fails":
        with jobs_run_here(app), _refused(app.state.celery_app.worker_database):
            response = await draft.replace([], [plain_file(2)])
    else:
        response = await draft.replace([], [plain_file(2)])

    assert (response.status_code, succeeded.status_code) == (200, 200), response.text
    assert response.json()["data"].keys() == succeeded.json()["data"].keys()
    [line] = [each.getMessage() for each in caplog.records if each.name == REMOVAL_LOGGER_NAME]
    outcome = {
        "the queue does not take it": "outcome=queue_unavailable excType=",
        "the deletion fails": "outcome=failed reason=database excType=sqlalchemy.exc.",
    }[trouble]
    assert line.startswith(f"datasetRemoval version={old.id} {outcome}")
    assert "\n" not in line
    states = [each.state for each in await versions_of(audit_db, draft.id)]
    assert states == ["sealed", "sealed"]
    await _finishes(audit_db, worker, draft, old)


@contextmanager
def _refused(database: WorkerDatabase) -> Iterator[None]:
    """Refuse every deletion from a dataset table that is sent through a worker's database."""

    def refuse(_c: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("DELETE FROM dataset"):
            raise OperationalError("made up", {}, Exception("made up"))

    with database.session():  # The engine is built with the first session.
        engine = database.engine
    assert engine is not None
    event.listen(engine, "before_cursor_execute", refuse)
    try:
        yield
    finally:
        event.remove(engine, "before_cursor_execute", refuse)


async def test_a_change_that_fails_deletes_nothing(
    audit_client: httpx.AsyncClient,
    app: FastAPI,
    audit_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 換檔失敗時不刪舊版本: refused, failed at a write, and lost at the commit."""
    spy = PublishSpy().install(monkeypatch)
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [plain_file()])
    [first] = await versions_of(audit_db, draft.id)
    before = await version_row_of(audit_db, first.id), await below(audit_db, first.id)

    refused = await draft.replace([], [plain_file(2)], fieldRoles={"nothing": "input"})
    with write_faults(app.state.engine.sync_engine) as faults:
        faults.arm(3)
        failed = await draft.replace([], [plain_file(2)])
        faults.arm(None)
        revision, parts = await draft.request([], [plain_file(2)])
        lost = await _lose_the_commit(draft, revision, parts, monkeypatch)
    await run_daily(app)

    assert [each.status_code for each in (refused, failed, lost)] == [400, 500, 500]
    assert spy.calls == []
    assert (await stored_task(audit_db, draft.id)).dataset_version_id == first.id
    assert (await version_row_of(audit_db, first.id), await below(audit_db, first.id)) == before


async def _lose_the_commit(
    draft: Draft, revision: str, parts: Parts, patched: pytest.MonkeyPatch
) -> httpx.Response:
    """Send the change and lose the connection at its commit, which the database never saw."""

    async def lost(_: AsyncSession) -> None:
        raise OperationalError("made up", {}, Exception("made up"), connection_invalidated=True)

    with patched.context() as only_here:
        only_here.setattr(AsyncSession, "commit", lost)
        return await draft.send(revision, parts)
