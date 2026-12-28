"""What deleting the content of a version says, writes and leaves (#1295; specs dataset-version
"刪除舊版本的紀錄沒有內容" and dataset-protected-content; Hard Rule 6).

Everything protected in the files is a canary. ``test_dataset_leak_scan.py`` looks at every
endpoint while no version is deleted, and nothing here is asked of an endpoint of its own: there
is none, which ``test_nobody_can_ask_for_a_deletion`` shows by calling them all.
"""

import io
import logging
import tempfile
import uuid
from collections.abc import Callable, Iterator
from contextlib import nullcontext
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.core.db import Base
from app.modules.dataset.models import DatasetVersion
from tests.factories.datasets import source_file
from tests.support.dataset_change import Draft, dataset_files
from tests.support.leak_calls import CALLS
from tests.support.leak_scan import Scan, Watch, found_in, marked_file, secrets_of, worker_messages
from tests.support.leak_scene import (
    PEOPLE,
    ROLES,
    Scene,
    call_everything,
    marked_task,
    target_of,
)
from tests.support.task_create import stored_files
from tests.support.task_list import Role, sign_in
from tests.support.version_removal import jobs_run_here, run_daily, undeletable, versions_of

pytestmark = pytest.mark.integration


@pytest.fixture
def watch(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Iterator[Watch]:
    """Watch the logs, the audit table, the worker's messages and the temporary directory."""
    spool = tmp_path / "spool"
    spool.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(spool))
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    with worker_messages() as messages:
        yield Watch(app.state.engine.sync_engine, audit_db, spool, log, caplog, messages)


@pytest.fixture
async def scene(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Scene:
    owner = await sign_in(audit_client, audit_db, "owner@example.com")
    ready = await marked_task(owner, audit_db)
    return Scene(owner, ready, await marked_task(owner, audit_db, missing=[2, 4]))


async def _stored(db: AsyncSession, root: Path) -> str:
    """Return every column of every row, and the names and content of every stored file."""
    await db.rollback()
    told = [
        repr(tuple(row))
        for table in Base.metadata.sorted_tables
        for row in await db.execute(select(table))
    ]
    for path in stored_files(root):
        told += [str(path.relative_to(root)), path.read_bytes().decode("utf-8", "replace")]
    return "\n".join(told)


@pytest.mark.parametrize("how", ["at once", "a file cannot be deleted", "by the daily run"])
async def test_a_deletion_tells_nothing_and_leaves_nothing(
    app: FastAPI, scene: Scene, watch: Watch, tmp_path: Path, how: str
) -> None:
    """[05-03-S76] Scenarios: 刪除舊版本的紀錄沒有內容; 刪除之後平台上找不到舊版本的內容."""
    root = tmp_path / "uploads"
    known = await secrets_of(watch.db)
    for draft in (Draft(scene.owner, scene.short.id), Draft(scene.owner, scene.ready.id)):
        kept = dataset_files(root)
        public = source_file([{"text": "new 1"}, {"text": "new 2"}], public=["text"])
        blocked = undeletable(tmp_path, kept) if how.startswith("a file") else nullcontext()
        with blocked, nullcontext() if how == "by the daily run" else jobs_run_here(app):
            changed = await draft.replace([], [public], fieldRoles={"text": "input"})
        assert changed.status_code == 200, changed.text
        assert (await versions_of(watch.db, draft.id))[0].state == (
            "content_deleted" if how == "at once" else "sealed"
        )
        if how != "at once":
            await run_daily(app)
        assert (await versions_of(watch.db, draft.id))[0].state == "content_deleted"

    log = watch.log.getvalue()
    assert "datasetRemoval" in log
    assert ("outcome=failed" in log) == how.startswith("a file")
    assert found_in(log + "".join(watch.messages), known) == []
    assert await watch.leaks() == []
    assert found_in(await _stored(watch.db, root), known, hints=False) == []
    assert "public text" not in await _stored(watch.db, root)


async def test_a_line_that_names_a_file_is_caught(scene: Scene, watch: Watch) -> None:
    """The check above finds a leak: here the line of a failure holds the file's name."""
    logging.getLogger("app.modules.task.dataset_removal").warning("left %s", marked_file().name)

    assert await watch.leaks() == ["log: file name"]


@pytest.mark.parametrize("kind", ["annotator", "reviewer", "leader"])
async def test_nobody_can_ask_for_a_deletion(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    scene: Scene,
    watch: Watch,
    kind: str,
) -> None:
    """Scenario: 沒有刪除的入口, with a version that waits for the daily run."""
    draft = Draft(scene.owner, scene.ready.id)
    replaced = await draft.replace([], [marked_file(5)], fieldRoles=ROLES)
    assert replaced.status_code == 200, replaced.text
    [waiting, _] = await versions_of(audit_db, draft.id)
    email, person = "caller@example.com", PEOPLE[kind]
    roles = [Role(task.id, role) for task in (scene.ready, scene.short) for role in person.roles]
    caller = await sign_in(audit_client, audit_db, email, *roles)
    ready, short = [await target_of(audit_db, task, email) for task in (scene.ready, scene.short)]
    scan = Scan(caller, audit_db, watch.engine)

    await call_everything(scan, ready, short)

    assert set(scan.statuses) == set(CALLS)
    assert scan.leaks == []
    assert await watch.leaks() == []
    assert await _states(audit_db) == {"sealed"}
    assert waiting.id in await _versions(audit_db)


async def _states(db: AsyncSession) -> set[str]:
    await db.rollback()
    return set(await db.scalars(select(DatasetVersion.state)))


async def _versions(db: AsyncSession) -> set[uuid.UUID]:
    return set(await db.scalars(select(DatasetVersion.id)))
