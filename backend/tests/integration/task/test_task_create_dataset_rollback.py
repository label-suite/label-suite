"""A creation with a dataset that fails on the way leaves nothing (spec task-creation "建立中途
失敗就整件事回到原狀"; 05-03-S52).

``Faults`` numbers every write of one creation: each batch opened, file stored and batch
published in the upload storage, each statement that writes a creation's table, and the
commit. One creation counts them; then each is made to fail once. The writes of the sign-in
itself are not counted.
"""

import io
import re
import tempfile
import uuid
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.upload_storage import UploadBatch, UploadStorage, UploadStorageError
from tests.factories.datasets import CANARIES
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import PDF, FilePart, row_counts, stored_files
from tests.support.task_create_dataset import (
    assert_nothing_left,
    canary_request,
    dataset_counts,
    send_dataset,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

ATTACHMENTS: list[FilePart] = [("annotatorAttachments", "CANARY-guide.pdf", PDF)]
_WRITES = re.compile(r"\s*(?:INSERT INTO|UPDATE)\s+(?:task|dataset|audit_events)")


def _database_error() -> OperationalError:
    """Return an error whose text holds an answer, as a refused row's detail would.

    The name of the constant and not its value is in the source, which a traceback shows.
    """
    leaked = CANARIES["answer"]
    return OperationalError(leaked, {}, Exception(leaked))


class Faults:
    """Counts the write points of a creation and fails the ``fail_at``-th one."""

    def __init__(self) -> None:
        self.points: list[str] = []
        self.fail_at: int | None = None
        self.writing = False

    def arm(self, fail_at: int | None) -> None:
        self.points, self.fail_at, self.writing = [], fail_at, False

    def pass_through(self, name: str, error: Exception) -> None:
        self.points.append(name)
        if len(self.points) == self.fail_at:
            raise error

    def statement(self, *args: Any) -> None:
        if _WRITES.match(str(args[2])):
            self.writing = True
            words = " ".join(str(args[2]).split()[:3])
            self.pass_through(words, _database_error())

    def commit(self, _connection: Any) -> None:
        if self.writing:
            self.pass_through("COMMIT", _database_error())


@pytest.fixture
async def faults(
    app: FastAPI, audit_client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Faults]:
    found = Faults()

    def counted(owner: type, name: str) -> None:
        original = getattr(owner, name)

        def call(self: Any, *args: Any) -> Any:
            found.pass_through(f"storage {name}", UploadStorageError(f"{name}_failed"))
            return original(self, *args)

        monkeypatch.setattr(owner, name, call)

    counted(UploadStorage, "begin")
    counted(UploadBatch, "stage")
    counted(UploadBatch, "publish")
    engine = app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", found.statement)
    event.listen(engine, "commit", found.commit)
    try:
        yield found
    finally:
        event.remove(engine, "before_cursor_execute", found.statement)
        event.remove(engine, "commit", found.commit)


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


async def _send(member: Browser, key: str) -> httpx.Response:
    files, roles = canary_request()
    return await send_dataset(member, files, key=key, attachments=ATTACHMENTS, fieldRoles=roles)


async def _number_of_points(member: Browser, faults: Faults) -> list[str]:
    faults.arm(None)
    response = await _send(member, str(uuid.uuid4()))
    assert response.status_code == 201, response.text
    return faults.points


async def _one_task(db: AsyncSession) -> None:
    assert set((await row_counts(db)).values()) == {1}
    counts = await dataset_counts(db)
    assert (counts["dataset"], counts["dataset_version"], counts["audit_events"]) == (1, 1, 1)


POINTS = 24
"""How many writes one creation with one attachment, source file and document makes."""


async def test_a_creation_has_every_kind_of_write_point(member: Browser, faults: Faults) -> None:
    """The faults below are only worth something while they reach everything that is written."""
    points = await _number_of_points(member, faults)

    assert len(points) == POINTS, points
    assert points[-1] == "COMMIT"
    assert points.count("storage begin") == points.count("storage publish") == 3
    assert points.count("storage stage") == 3
    written = {point.split()[-1] for point in points if point.startswith(("INSERT", "UPDATE"))}
    assert (
        written
        == {
            "task",
            "task_config_version",
            "task_guideline_version",
            "task_membership",
            "task_creation_request",
            "dataset",
            "dataset_version",
            "dataset_import_batch",
            "dataset_item",
            "dataset_item_private",
            "audit_events",
        }
        | {"SET"} & written
    )


@pytest.mark.parametrize("fail_at", range(1, POINTS + 1))
async def test_a_failure_at_any_write_leaves_nothing(
    member: Browser,
    faults: Faults,
    audit_db: AsyncSession,
    app: FastAPI,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capture_logs: Callable[[Settings], io.StringIO],
    fail_at: int,
) -> None:
    """[05-03-S52] Scenario: 建立任務失敗時不留資料."""
    waiting = tmp_path / "waiting"
    waiting.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(waiting))
    logs = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    key = str(uuid.uuid4())
    faults.arm(fail_at)

    failed = await _send(member, key)

    body = assert_error(failed, 500, "INTERNAL_ERROR")
    assert body["success"] is False
    assert len(faults.points) == fail_at
    assert "CANARY" not in failed.text + str(failed.headers)
    assert "CANARY" not in logs.getvalue()
    await assert_nothing_left(audit_db, tmp_path / "uploads")
    assert list(waiting.iterdir()) == []

    faults.arm(None)
    again = await _send(member, key)

    assert again.status_code == 201, again.text
    await _one_task(audit_db)


@pytest.mark.parametrize("applied", [True, False], ids=["committed", "not-committed"])
async def test_an_unknown_result_is_settled_by_sending_again(
    member: Browser,
    audit_db: AsyncSession,
    faults: Faults,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    applied: bool,
) -> None:
    """Scenario: 不知道有沒有成立時用同一個識別再送."""
    key = str(uuid.uuid4())
    commit = AsyncSession.commit

    async def lost(self: AsyncSession) -> None:
        if not faults.writing:
            await commit(self)
            return
        if applied:
            await commit(self)
        raise OperationalError(
            "COMMIT", {}, Exception("connection lost"), connection_invalidated=True
        )

    faults.arm(None)
    with monkeypatch.context() as patched:
        patched.setattr(AsyncSession, "commit", lost)
        unknown = await _send(member, key)

    assert_error(unknown, 500, "INTERNAL_ERROR")
    # Kept either way: a committed task may refer to them. The daily sweep takes the others.
    assert len(stored_files(tmp_path / "uploads")) == 3
    again = await _send(member, key)

    assert again.status_code == (200 if applied else 201), again.text
    assert again.json()["data"]["datasetRecordCount"] == 3
    assert len(stored_files(tmp_path / "uploads")) == (3 if applied else 6)
    await _one_task(audit_db)
