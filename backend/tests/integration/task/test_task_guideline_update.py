"""Saving a task's guideline (spec task-settings "儲存標記說明只在指引內容改變時新增版本",
"儲存標記說明的檢查失敗時什麼都不寫且不帶檔名"; api-contract §updateTaskGuideline).

The task is created through ``POST /api/v1/tasks``, so version 1 holds real attachments in
the upload storage. A change of a text or an attachment adds a version and keeps the old
ones; the policy alone changes no version; resending what was read writes nothing. Every
refused save leaves the task, its versions and the storage as they were.
"""

import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI, Request
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.config import Settings
from app.core.db import get_db
from app.core.upload_storage import UploadStorage
from app.modules.task.creation_form import TaskCreateRequestLimits, get_task_create_request_limits
from app.modules.task.models import TaskGuidelineVersion
from app.modules.task.schemas import TaskSettingsDetailData
from app.modules.task.service import (
    TaskGuidelineUpdateService,
    TaskSettingsService,
    build_task_guideline_update_service,
    get_task_guideline_update_service,
)
from app.modules.task.statuses import TaskStatus
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_create import MARKDOWN, PDF, FilePart, stored_files
from tests.support.task_settings import (
    attachment_path,
    create_task,
    guideline_fields,
    read_detail,
    send_guideline,
    set_status,
)

pytestmark = pytest.mark.integration

FILES: list[FilePart] = [
    ("annotatorAttachments", "steps.pdf", PDF),
    ("reviewerAttachments", "grading.md", MARKDOWN),
]


async def _versions(db: AsyncSession, task_id: uuid.UUID) -> int:
    await db.rollback()
    count = await db.scalar(
        select(func.count())
        .select_from(TaskGuidelineVersion)
        .where(TaskGuidelineVersion.task_id == task_id)
    )
    return count or 0


def _uploads(tmp_path: Path) -> list[Path]:
    return stored_files(tmp_path / "uploads")


async def test_a_content_change_adds_a_version_and_keeps_the_old_ones(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改了指引內容就跳版本."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    first = await read_detail(leader, task_id)

    second = await send_guideline(
        leader, task_id, guideline_fields(first, annotatorGuidelineText="Read twice.")
    )
    assert second.status_code == 200, second.text
    after_two = second.json()["data"]
    third = await send_guideline(
        leader,
        task_id,
        guideline_fields(after_two, keptAnnotatorAttachments=[]),
        [("annotatorAttachments", "new.pdf", PDF + b"%new")],
    )

    assert third.status_code == 200, third.text
    data = third.json()["data"]
    assert after_two["guideline"]["versionNo"] == 2
    assert data["guideline"]["versionNo"] == 3
    assert [a["fileName"] for a in data["guideline"]["annotator"]["attachments"]] == ["new.pdf"]
    assert data["guideline"]["annotator"]["text"] == "Read twice."
    assert data["revision"] != after_two["revision"] != first["revision"]
    assert await _versions(account_db, task_id) == 3
    old = await leader.request("GET", attachment_path(task_id, 2, "annotator", 0))
    assert old.status_code == 200 and old.content == PDF
    new = await leader.request("GET", attachment_path(task_id, 3, "annotator", 0))
    assert new.content == PDF + b"%new"


async def test_changing_only_the_policy_keeps_the_version(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只改強制顯示不跳版本."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    before = await read_detail(leader, task_id)

    response = await send_guideline(leader, task_id, guideline_fields(before, forceGuideline=True))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["guideline"]["versionNo"] == 1
    assert data["guideline"]["forceGuideline"] is True
    assert data["guideline"]["annotator"] == before["guideline"]["annotator"]
    assert data["revision"] != before["revision"]
    assert await _versions(account_db, task_id) == 1


async def test_sending_back_what_was_read_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    leader, task_id = await create_task(client, account_db, files=FILES)
    before = await read_detail(leader, task_id)
    files = _uploads(tmp_path)

    response = await send_guideline(leader, task_id, guideline_fields(before))

    assert response.status_code == 200, response.text
    assert response.json()["data"] == before
    assert await _versions(account_db, task_id) == 1
    assert _uploads(tmp_path) == files


async def test_changing_one_group_copies_the_other_as_it_was(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩個角色的說明各自維護."""
    leader, task_id = await create_task(
        client, account_db, files=FILES, reviewerGuidelineText="Check the label."
    )
    before = await read_detail(leader, task_id)

    response = await send_guideline(
        leader, task_id, guideline_fields(before, annotatorGuidelineText="New words.")
    )

    data = response.json()["data"]
    assert data["guideline"]["reviewer"] == before["guideline"]["reviewer"]
    copied = await leader.request("GET", attachment_path(task_id, 2, "reviewer", 0))
    assert copied.status_code == 200 and copied.content == MARKDOWN


async def test_waiting_for_iaa_only_the_policy_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 等待階段改不了強制顯示."""
    leader, task_id = await create_task(client, account_db)
    await set_status(account_db, task_id, "waiting_iaa_confirmation")
    before = await read_detail(leader, task_id)

    policy = await send_guideline(
        leader,
        task_id,
        guideline_fields(before, forceGuideline=True, annotatorGuidelineText="Changed."),
        headers={"Accept-Language": "zh-TW"},
    )
    text = await send_guideline(
        leader, task_id, guideline_fields(before, annotatorGuidelineText="Changed.")
    )

    assert assert_error(policy, 409, "TASK_NOT_DRAFT")["message"] == (
        "任務已不是草稿，無法進行這項操作。"
    )
    assert text.status_code == 200, text.text
    assert text.json()["data"]["guideline"]["versionNo"] == 2
    assert text.json()["data"]["guideline"]["forceGuideline"] is False


@pytest.mark.parametrize("status", ["dry_run_in_progress", "official_run_in_progress", "completed"])
async def test_a_locked_status_refuses_the_guideline(
    client: httpx.AsyncClient, account_db: AsyncSession, status: TaskStatus
) -> None:
    leader, task_id = await create_task(client, account_db)
    await set_status(account_db, task_id, status)
    before = await read_detail(leader, task_id)

    response = await send_guideline(
        leader,
        task_id,
        guideline_fields(before, annotatorGuidelineText="Changed."),
        headers={"Accept-Language": "zh-TW"},
    )

    assert assert_error(response, 409, "TASK_GUIDELINE_LOCKED")["message"] == (
        "這個任務的標記說明已不能編輯。"
    )
    assert await read_detail(leader, task_id) == before
    assert await _versions(account_db, task_id) == 1


def _problems(response: httpx.Response) -> list[tuple[str, str]]:
    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    return [(e["field"], e["code"]) for e in body["errors"]]


@pytest.mark.parametrize(
    ("changes", "files", "expected"),
    [
        ({"reviewerGuidelineText": "字" * 10_001}, [], [("reviewerGuidelineText", "too_long")]),
        (
            {"keptAnnotatorAttachments": [0, 5]},
            [],
            [("keptAnnotatorAttachments.1", "unknown_attachment")],
        ),
        ({"keptAnnotatorAttachments": [0, 0]}, [], [("keptAnnotatorAttachments.1", "duplicate")]),
        (
            {},
            [("annotatorAttachments", f"g{i}.pdf", PDF) for i in range(10)],
            [("annotatorAttachments", "too_many_attachments")],
        ),
        (
            {},
            [("reviewerAttachments", "a.pdf", b"plain text")],
            [("reviewerAttachments.0", "unsupported_format")],
        ),
        (
            {},
            [("reviewerAttachments", "a.gif", b"GIF89a")],
            [("reviewerAttachments.0", "unsupported_format")],
        ),
        (
            {},
            [("annotatorAttachments", "big.pdf", PDF + b"0" * 20_971_520)],
            [("annotatorAttachments.0", "too_large")],
        ),
    ],
)
async def test_a_refused_check_stores_nothing_and_names_no_file(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    tmp_path: Path,
    changes: dict[str, Any],
    files: list[FilePart],
    expected: list[tuple[str, str]],
) -> None:
    """Scenario: 儲存標記說明的檢查失敗時什麼都不寫且不帶檔名."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    before = await read_detail(leader, task_id)
    stored = _uploads(tmp_path)

    response = await send_guideline(leader, task_id, guideline_fields(before, **changes), files)

    assert _problems(response) == expected
    for _, name, _ in files:
        assert name not in response.text
    assert await read_detail(leader, task_id) == before
    assert await _versions(account_db, task_id) == 1
    assert _uploads(tmp_path) == stored


SMALL = TaskCreateRequestLimits(payload_max_bytes=512, attachment_max_bytes=64)


@pytest.fixture
def small_limits(app: FastAPI) -> Iterator[Callable[[], None]]:
    """Return a switch that serves ``SMALL`` from then on, once the task exists."""

    def install() -> None:
        # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
        app.dependency_overrides[get_task_create_request_limits] = lambda: SMALL

    yield install
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
    app.dependency_overrides.pop(get_task_create_request_limits, None)


async def test_a_request_over_its_limits_is_too_large(
    client: httpx.AsyncClient, account_db: AsyncSession, small_limits: Callable[[], None]
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    small_limits()

    response = await send_guideline(
        leader, task_id, guideline_fields(before), [("annotatorAttachments", "a.pdf", PDF * 40)]
    )

    assert_error(response, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
    assert await read_detail(leader, task_id) == before


class FailingReader(TaskSettingsService):
    """Fails the read-back of a save, as a lost connection would."""

    async def detail(self, grant: AccessGrant) -> TaskSettingsDetailData:
        raise OperationalError("SELECT", {}, Exception("connection lost"))


@pytest.fixture
def failing_read(app: FastAPI) -> Iterator[None]:
    def build(
        request: Request, db: Annotated[AsyncSession, Depends(get_db)]
    ) -> TaskGuidelineUpdateService:
        settings: Settings = request.app.state.settings
        storage = UploadStorage(settings.upload_storage_root)
        return build_task_guideline_update_service(db, storage=storage, reader=FailingReader(db))

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D3
    app.dependency_overrides[get_task_guideline_update_service] = build
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D3
    app.dependency_overrides.pop(get_task_guideline_update_service, None)


async def test_a_failure_during_the_write_rolls_back_and_drops_the_new_files(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path, failing_read: None
) -> None:
    leader, task_id = await create_task(client, account_db, files=FILES)
    before = await read_detail(leader, task_id)
    stored = _uploads(tmp_path)

    response = await send_guideline(
        leader,
        task_id,
        guideline_fields(before, annotatorGuidelineText="Changed."),
        [("annotatorAttachments", "new.pdf", PDF)],
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert await read_detail(leader, task_id) == before
    assert await _versions(account_db, task_id) == 1
    assert _uploads(tmp_path) == stored
