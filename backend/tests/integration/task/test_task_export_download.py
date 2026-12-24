"""Downloading the file of an export through the API (spec task-exports; export-files 6.3)."""

import uuid
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Message, Receive, Scope, Send

from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from tests.factories.tasks import add_membership
from tests.support.annotation_work import WorkRun, add_record, add_slot
from tests.support.browser import Browser
from tests.support.profile import set_user
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    NAME,
    ExportTask,
    add_export,
    app_files,
    export_path,
    export_task,
    fetch,
    record,
    set_member,
    shape,
    signed_in,
    stored,
)
from tests.unit.task.test_export_errors import CASES

pytestmark = pytest.mark.integration

MESSAGES = {code: {"zh-TW": zh_tw, "en": en} for _, _, code, _, zh_tw, en in CASES}
MONTH = timedelta(days=30)


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def other(audit_client: httpx.AsyncClient, task: ExportTask) -> Browser:
    """The leader who did not export."""
    return await signed_in(audit_client, "other-one@example.com")


async def _refused(
    browser: Browser, task: ExportTask, export_id: uuid.UUID, code: str, language: str = "en"
) -> None:
    """Assert the ``409`` with exactly the message of the contract, in the language asked for."""
    response = await fetch(browser, task, export_id, language)
    body = assert_status(response, 409, code)
    assert body["message"] == MESSAGES[code][language]
    assert response.headers["Content-Language"] == language


async def test_the_file_is_the_one_that_was_exported(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 重新下載給的是原檔."""
    db = audit_db
    export_id = await add_export(db, task, files)
    annotator = await add_membership(db, task_id=task.task_id, user_id=task.other)
    run = WorkRun(task.task_id, task.cycle_id, task.run_id)
    slot = await add_slot(db, run, annotator.id)
    await add_record(db, run, slot, annotator.id, "submitted", answer="changed since")

    first = await fetch(other, task, export_id)
    second = await other.request(
        "GET",
        export_path(task.task_id, export_id),
        params={"annotator": "x"},
        headers={"Range": "bytes=0-9"},
    )

    for response in (first, second):
        assert (response.status_code, response.content) == (200, BODY)
        assert response.headers["Content-Disposition"].endswith(f"''{NAME}")
        assert "Content-Range" not in response.headers


async def test_the_headers_of_a_download(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 下載的標頭."""
    headers = (await fetch(other, task, await add_export(audit_db, task, files))).headers

    assert headers["Content-Type"] == "application/octet-stream"
    assert headers["Content-Disposition"] == f"attachment; filename*=UTF-8''{NAME}"
    assert headers["Content-Length"] == str(len(BODY))
    assert headers["Cache-Control"] == "private, no-store"
    assert headers["X-Content-Type-Options"] == "nosniff"


@pytest.mark.parametrize("language", ["zh-TW", "en"])
async def test_every_state_has_a_code_and_a_message_of_its_own(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    language: str,
) -> None:
    """Scenarios: 每一種狀態各有自己的錯誤碼, 拒絕的訊息跟著語言, 沒有列出來的仍照下載的規則."""
    db, now = audit_db, utc_now()
    damaged = await add_export(db, task, files)
    for path in stored(files.root):
        path.unlink()
    refused = {
        await add_export(db, task, files, source_deleted=True): "TASK_EXPORT_SOURCE_DELETED",
        await add_export(db, task, files, at=now - MONTH): "TASK_EXPORT_EXPIRED",
        await add_export(db, task): "TASK_EXPORT_NOT_READY",
        await add_export(db, task, failure_code="too_large"): "TASK_EXPORT_TOO_LARGE",
        await add_export(db, task, failure_code="store_failed"): "TASK_EXPORT_FAILED",
        await add_export(db, task, at=now - timedelta(hours=1)): "TASK_EXPORT_FAILED",
        damaged: "TASK_EXPORT_DAMAGED",
        await add_export(db, task, files, requested_by=await _former(db, task)): (
            "TASK_EXPORT_REVOKED"
        ),
    }

    for export_id, code in refused.items():
        await _refused(other, task, export_id, code, language)


async def _former(db: AsyncSession, task: ExportTask) -> uuid.UUID:
    """Write a leader who was removed from the task."""
    elsewhere = await export_task(db, "former")
    await add_membership(
        db,
        task_id=task.task_id,
        user_id=elsewhere.leader,
        task_role="project_leader",
        membership_status="removed",
    )
    return elsewhere.leader


async def test_asking_again_does_not_extend_the_time(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 再按一次不延長期限."""
    export_id = await add_export(audit_db, task, files, at=utc_now() - MONTH)
    before = await record(audit_db, export_id)

    for _ in range(2):
        await _refused(other, task, export_id, "TASK_EXPORT_EXPIRED")

    assert await record(audit_db, export_id) == before


async def test_whatever_cannot_be_seen_is_the_same_not_found(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 四種找不到."""
    second = await export_task(audit_db, "two")
    await add_membership(
        audit_db, task_id=second.task_id, user_id=task.other, task_role="project_leader"
    )
    old = await add_export(audit_db, task, files, at=utc_now() - timedelta(days=367))
    elsewhere = await add_export(audit_db, second, files)

    answers = [
        await fetch(other, task, export_id)
        for export_id in (uuid.uuid4(), elsewhere, old, "not-a-uuid")
    ]

    assert_status(answers[0], 404, "NOT_FOUND")
    assert len({shape(answer) for answer in answers}) == 1


@pytest.mark.parametrize("damage", ["changed", "shortened", "deleted"])
async def test_a_file_that_is_not_the_same_is_not_delivered_until_it_is_back(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    damage: str,
) -> None:
    """Scenarios: 到期或驗證不符就拒絕, 檔案放回來就能下載."""
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)
    [path] = stored(files.root)
    if damage == "deleted":
        path.unlink()
    else:
        path.write_bytes(BODY[:-1] + (b"!" if damage == "changed" else b""))

    response = await fetch(other, task, export_id)
    await _refused(other, task, export_id, "TASK_EXPORT_DAMAGED")
    assert BODY[:10] not in response.content
    assert await record(audit_db, export_id) == before

    path.write_bytes(BODY)
    path.chmod(0o600)
    assert (await fetch(other, task, export_id)).content == BODY


@pytest.mark.parametrize("language", ["zh-TW", "en"])
@pytest.mark.parametrize("change", ["disabled", "removed", "only a reviewer"])
async def test_an_export_of_somebody_who_leads_no_longer_is_revoked(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    change: str,
    language: str,
) -> None:
    """Scenario: 匯出人不再是專案負責人."""
    export_id = await add_export(audit_db, task, files)
    if change == "only a reviewer":
        await add_membership(
            audit_db, task_id=task.task_id, user_id=task.leader, task_role="reviewer"
        )
    await set_member(audit_db, task, task.leader, "disabled" if change == "disabled" else "removed")

    await _refused(other, task, export_id, "TASK_EXPORT_REVOKED", language)


async def test_an_export_can_be_downloaded_again_once_its_leader_is_back(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 匯出人恢復之後又能下載."""
    export_id = await add_export(audit_db, task, files)
    before, kept = await record(audit_db, export_id), stored(files.root)

    for change in ("disabled", "removed"):
        await set_member(audit_db, task, task.leader, change)
        await _refused(other, task, export_id, "TASK_EXPORT_REVOKED")
        await set_member(audit_db, task, task.leader, "active")
        response = await fetch(other, task, export_id)
        assert (response.status_code, response.content) == (200, BODY)

    assert await record(audit_db, export_id) == before
    assert stored(files.root) == kept


async def test_the_account_of_who_exported_does_not_matter(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, other: Browser
) -> None:
    """Scenario: 匯出人的平台帳號被停用或刪除."""
    export_id = await add_export(audit_db, task, files)

    await set_user(audit_db, task.leader, is_active=False)
    disabled = await fetch(other, task, export_id)
    await set_user(audit_db, task.leader, anonymized_at=utc_now(), anonymized_code="A1B2C3")
    deleted = await fetch(other, task, export_id)

    for response in (disabled, deleted):
        assert (response.status_code, response.content) == (200, BODY)


async def test_a_download_that_has_begun_is_finished(
    app: FastAPI,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    audit_client: httpx.AsyncClient,
) -> None:
    """Scenario: 收到一半時檔案被清掉 (the file deleted straight from the storage)."""
    body = bytes(range(256)) * 4_096
    export_id = await add_export(audit_db, task, files, body=body)
    other = await signed_in(audit_client, "other-one@example.com")
    blocks: list[int] = []

    async def lose_everything() -> None:
        for path in stored(files.root):
            path.unlink()
        await set_member(audit_db, task, task.other, "removed")

    async def slowed(scope: Scope, receive: Receive, send: Send) -> None:
        async def watched(message: Message) -> None:
            await send(message)
            if message["type"] == "http.response.body":
                blocks.append(len(message["body"]))
                if len(blocks) == 1:
                    await lose_everything()

        await app(scope, receive, watched)

    transport = httpx.ASGITransport(app=slowed)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        half = Browser(client)
        half.cookies = dict(other.cookies)
        response = await fetch(half, task, export_id)

    assert (response.status_code, response.content) == (200, body)
    assert blocks[:4] == [256 * 1024] * 4
    assert_status(await fetch(other, task, export_id), 404, "NOT_FOUND")
