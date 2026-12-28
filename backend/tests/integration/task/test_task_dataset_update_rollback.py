"""A change of the source files that fails on the way leaves nothing, and works the next time.

Spec task-dataset-replacement "失敗不留半套而且可以再來一次"; design D13. Every statement that
writes and the commit fail once at the boundary to the driver, and the upload storage fails for
real, because its directories cannot be written. After each failure everything a change may
write is as it was, and the same request with the same ``revision`` succeeds.
"""

import io
import os
import tempfile
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path

import httpx
import psycopg2
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.core.config import Settings
from app.modules.dataset import tasks as dataset_tasks
from app.modules.dataset.stored_files import REVIEW_NAMESPACE, SOURCE_NAMESPACE
from tests.conftest import TEST_DATABASE_URL
from tests.factories.datasets import SourceFile, canary_file
from tests.factories.tasks import add_draft_without_dataset
from tests.support.browser import Browser
from tests.support.dataset_change import (
    Draft,
    Parts,
    create_draft,
    dataset_files,
    problems_of,
    state_of,
    versions_of,
)
from tests.support.profile import assert_error
from tests.support.task_create_dataset import canary_request
from tests.support.task_list import sign_in, stored_task, user_id_of
from tests.support.write_points import WriteFaults, write_faults

pytestmark = pytest.mark.integration

CHANGE = [
    "UPDATE task SET",
    "INSERT INTO task_config_version",
    "UPDATE dataset SET",
    "INSERT INTO dataset_version",
    "INSERT INTO dataset_import_batch",
    "INSERT INTO dataset_item",
    "INSERT INTO dataset_item_private",
    "INSERT INTO dataset_import_batch",
    "INSERT INTO dataset_item",
    "INSERT INTO dataset_item_private",
    "UPDATE dataset_version SET",
    "UPDATE dataset_version SET",
    "INSERT INTO audit_events",
    "UPDATE task SET",
    "COMMIT",
]
"""Every write of a change that keeps one file and adds one, in order."""
FIRST = [
    *CHANGE[:2],
    "INSERT INTO dataset",
    "INSERT INTO dataset_version",
    *CHANGE[7:],
]
"""Every write of a draft's first dataset."""


@dataclass(frozen=True)
class Case:
    """A draft and the change that is about to be sent; ``number`` is the version it makes."""

    draft: Draft
    db: AsyncSession
    root: Path
    revision: str
    parts: Parts
    number: int

    async def send(self) -> httpx.Response:
        return await self.draft.send(self.revision, self.parts)

    async def state(self) -> dict[str, object]:
        return await state_of(self.db, self.draft.id, self.root)

    async def assert_done(self, response: httpx.Response) -> None:
        """Assert that the change is there once, and no draft version."""
        assert response.status_code == 200, response.text
        versions = await versions_of(self.db, self.draft.id)
        assert [(v.version_no, v.state) for v in versions] == [
            (number, "sealed") for number in range(1, self.number + 1)
        ]
        task = await stored_task(self.db, self.draft.id)
        assert task.dataset_version_id == versions[-1].id
        if self.number > 1:
            assert versions[-1].parent_version_id == versions[-2].id


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _case(
    kind: str, leader: Browser, db: AsyncSession, tmp_path: Path, files: Sequence[SourceFile]
) -> Case:
    if kind == "first":
        user = await user_id_of(db, "leader@example.com")
        draft = Draft(leader, (await add_draft_without_dataset(db, user)).id)
        kept: list[int] = []
    else:
        before, roles = canary_request()
        draft, kept = await create_draft(leader, before, fieldRoles=roles), [1]
    revision, parts = await draft.request(kept, files, fieldRoles={"text": "input"})
    return Case(draft, db, tmp_path / "uploads", revision, parts, len(kept) + 1)


@pytest.fixture(params=["change", "first"])
async def case(
    request: pytest.FixtureRequest, leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> Case:
    return await _case(request.param, leader, audit_db, tmp_path, [canary_file()])


@pytest.fixture
def faults(app: FastAPI, audit_client: httpx.AsyncClient) -> Iterator[WriteFaults]:
    with write_faults(app.state.engine.sync_engine) as found:
        yield found


@pytest.mark.parametrize(("kind", "points"), [("change", CHANGE), ("first", FIRST)])
async def test_the_writes_of_a_change(
    leader: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    faults: WriteFaults,
    kind: str,
    points: list[str],
) -> None:
    """The faults below are only worth something while they reach everything that is written."""
    case = await _case(kind, leader, audit_db, tmp_path, [canary_file()])
    faults.arm(None)

    await case.assert_done(await case.send())

    written = [" ".join(p.split()[: 2 if p.startswith("UPDATE") else 3]) for p in faults.points]
    assert written == [" ".join(p.split()[: 2 if p.startswith("UPDATE") else 3]) for p in points]


async def _fails_and_works_again(
    case: Case,
    faults: WriteFaults,
    fail_at: int,
    waiting: Path,
    logs: io.StringIO,
) -> None:
    before = await case.state()
    faults.arm(fail_at)

    failed = await case.send()

    assert_error(failed, 500, "INTERNAL_ERROR")
    assert len(faults.points) == fail_at
    assert "CANARY" not in failed.text + str(failed.headers) + logs.getvalue()
    faults.arm(None)
    assert await case.state() == before
    assert os.listdir(waiting) == []
    await case.assert_done(await case.send())


@pytest.fixture
def waiting(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Give the process a temporary directory of its own."""
    directory = tmp_path / "waiting"
    directory.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(directory))
    return directory


@pytest.fixture
def logs(app: FastAPI, capture_logs: Callable[[Settings], io.StringIO]) -> io.StringIO:
    return capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))


@pytest.mark.parametrize("fail_at", range(1, len(CHANGE) + 1))
async def test_a_change_that_fails_at_any_write(
    leader: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    faults: WriteFaults,
    waiting: Path,
    logs: io.StringIO,
    fail_at: int,
) -> None:
    """[05-03-S69][05-03-S70] Scenarios: 換檔案失敗時不留新版本; 換檔案失敗之後可以再換一次."""
    case = await _case("change", leader, audit_db, tmp_path, [canary_file()])
    await _fails_and_works_again(case, faults, fail_at, waiting, logs)


@pytest.mark.parametrize("fail_at", range(1, len(FIRST) + 1))
async def test_a_first_dataset_that_fails_at_any_write(
    leader: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    faults: WriteFaults,
    waiting: Path,
    logs: io.StringIO,
    fail_at: int,
) -> None:
    """[05-03-S71] Scenario: 補上第一個資料集失敗之後可以再補一次."""
    case = await _case("first", leader, audit_db, tmp_path, [canary_file()])
    await _fails_and_works_again(case, faults, fail_at, waiting, logs)


# --- what fails before anything is written --------------------------------------------


@contextmanager
def _read_only(directory: Path) -> Iterator[None]:
    """Make a namespace of the storage and what is in it impossible to add to."""
    # The storage refuses a directory others can read, so each one is made the way it does.
    for path in (directory.parent, directory):
        path.mkdir(mode=0o700, exist_ok=True)
    closed = [directory, *(path for path in directory.iterdir() if path.is_dir())]
    for path in closed:
        path.chmod(0o500)
    try:
        yield
    finally:
        for path in closed:
            path.chmod(0o700)


@pytest.mark.skipif(os.geteuid() == 0, reason="root writes into any directory")
@pytest.mark.parametrize("namespace", [SOURCE_NAMESPACE, REVIEW_NAMESPACE])
async def test_a_file_that_cannot_be_stored(case: Case, namespace: str) -> None:
    """Scenario: 換檔案失敗時不留新版本 (the two places files are stored in)."""
    before = await case.state()

    with _read_only(case.root / namespace):
        failed = await case.send()

    assert_error(failed, 500, "INTERNAL_ERROR")
    assert await case.state() == before
    await case.assert_done(await case.send())


@pytest.mark.parametrize("broken", ["classification", "review", "content"])
async def test_a_refused_change_can_be_corrected(case: Case, broken: str) -> None:
    """Scenario: 換檔案失敗之後可以再換一次 (the checks)."""
    file = canary_file()
    change: dict[str, object] = {
        "classification": {"classification": replace(file.classification, other=())},
        "review": {"review": replace(file.review, basis=" ")},
        "content": {"content": file.content[:-2]},
    }[broken]
    before = await case.state()
    kept = [1] if case.number == 2 else []
    revision, parts = await case.draft.request(
        kept, [replace(file, **change)], fieldRoles={"text": "input"}
    )

    assert problems_of(await case.draft.send(revision, parts))

    assert await case.state() == before
    await case.assert_done(await case.send())


# --- when the result is unknown -------------------------------------------------------


def _next_day(root: Path) -> None:
    moment = (utc_now() - timedelta(hours=25)).timestamp()
    for namespace in (root / SOURCE_NAMESPACE, root / REVIEW_NAMESPACE):
        for path in (*sorted(namespace.rglob("*"), reverse=True), namespace):
            os.utime(path, (moment, moment))


def _sweep(settings: Settings) -> None:
    worker = create_celery_app(settings)
    try:
        worker.tasks[dataset_tasks.SWEEP_ORPHAN_DATASET_FILES].apply(throw=True)
    finally:
        worker.close()


@pytest.mark.parametrize("applied", [True, False], ids=["committed", "not-committed"])
async def test_an_unknown_result_deletes_no_file_in_use(
    case: Case, app: FastAPI, monkeypatch: pytest.MonkeyPatch, applied: bool
) -> None:
    """Scenario: 提交的結果不明時不誤刪."""
    before = dataset_files(case.root)
    commit = AsyncSession.commit

    async def lost(self: AsyncSession) -> None:
        if applied:
            await commit(self)
        raise OperationalError(
            "COMMIT", {}, Exception("connection lost"), connection_invalidated=True
        )

    with monkeypatch.context() as patched:
        patched.setattr(AsyncSession, "commit", lost)
        assert_error(await case.send(), 500, "INTERNAL_ERROR")

    left = dataset_files(case.root)
    assert len(left - before) == 2, "kept either way: a committed version may refer to them"
    _next_day(case.root)
    _sweep(app.state.settings)
    assert dataset_files(case.root) == (left if applied else before)
    again = await case.send()
    if applied:
        assert_error(again, 409, "TASK_SETTINGS_CONFLICT")
        assert len(await versions_of(case.db, case.draft.id)) == case.number
    else:
        await case.assert_done(again)


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs a server that can drop a connection")
async def test_a_connection_cut_at_the_commit(case: Case, app: FastAPI) -> None:
    """Scenario: 提交的結果不明時不誤刪 (the server really ends the connection)."""
    before = dataset_files(case.root)
    engine = app.state.engine.sync_engine
    address = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    cut: list[int] = []

    def cut_the_connection(connection: object) -> None:
        driver = connection.connection.driver_connection  # type: ignore[attr-defined]
        cut.append(driver.get_server_pid())
        with psycopg2.connect(address) as other, other.cursor() as cursor:
            cursor.execute("SELECT pg_terminate_backend(%s)", cut[-1:])

    event.listen(engine, "commit", cut_the_connection)
    try:
        failed = await case.send()
    finally:
        event.remove(engine, "commit", cut_the_connection)

    assert_error(failed, 500, "INTERNAL_ERROR")
    assert len(cut) == 1
    assert len(dataset_files(case.root) - before) == 2
    _next_day(case.root)
    _sweep(app.state.settings)
    assert dataset_files(case.root) == before
    await case.assert_done(await case.send())
