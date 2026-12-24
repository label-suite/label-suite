"""Downloading a guideline attachment (spec task-settings "指引附件只以版本、組別與序號下載";
api-contract §getTaskGuidelineAttachment).

An attachment is found by the task's version number, the group and its place in the group,
never by a storage key, so another task's file cannot be reached. A malformed or unknown
version, group or place is the same ``404``. The file is always an attachment, never shown
inline, and kept out of HTTP caches.
"""

import logging
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.task_authz import assert_status
from tests.support.task_create import MARKDOWN, PDF, FilePart, stored_files
from tests.support.task_list import Role, sign_in
from tests.support.task_settings import attachment_path, create_task

pytestmark = pytest.mark.integration

FILES: list[FilePart] = [
    ("annotatorAttachments", "steps.pdf", PDF),
    ("reviewerAttachments", "評分 notes.md", MARKDOWN),
]

OPENER = "app.modules.task.service.guideline_files"
"""The logger of the file that opens an attachment."""


async def test_a_reviewer_downloads_the_reviewer_group_as_an_attachment(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, task_id = await create_task(client, account_db, files=FILES)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    response = await reviewer.request("GET", attachment_path(task_id, 1, "reviewer", 0))

    assert response.status_code == 200, response.text
    assert response.content == MARKDOWN
    assert response.headers["Content-Type"].startswith("text/markdown")
    assert response.headers["Content-Disposition"] == (
        "attachment; filename*=UTF-8''%E8%A9%95%E5%88%86%20notes.md"
    )
    assert response.headers["Content-Length"] == str(len(MARKDOWN))
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Cache-Control"] == "private, no-store"
    annotator_group = await reviewer.request("GET", attachment_path(task_id, 1, "annotator", 0))
    assert annotator_group.status_code == 200 and annotator_group.content == PDF


def _comparable(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def test_a_wrong_version_group_or_place_is_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db, files=FILES)
    _, other_id = await create_task(client, account_db, "other@example.com", files=FILES)
    calls: list[tuple[uuid.UUID, Any, str, Any]] = [
        (task_id, 99, "annotator", 0),
        (task_id, "abc", "annotator", 0),
        (task_id, 0, "annotator", 0),
        (task_id, "01", "annotator", 0),
        (task_id, 99999999999, "annotator", 0),
        (task_id, 1, "leader", 0),
        (task_id, 1, "annotator", 7),
        (task_id, 1, "annotator", -1),
        (task_id, 1, "annotator", "x"),
        (other_id, 1, "annotator", 0),
    ]

    responses = [await leader.request("GET", attachment_path(*call)) for call in calls]

    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert "steps.pdf" not in response.text
    assert all(_comparable(r) == _comparable(responses[0]) for r in responses)


async def test_a_file_missing_from_the_storage_is_not_found(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 附件不在儲存裡: the same answer as a place that does not exist, and one line."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    for path in stored_files(tmp_path / "uploads"):
        path.unlink()
    caplog.clear()

    response = await leader.request("GET", attachment_path(task_id, 1, "annotator", 0))
    told = [each for each in caplog.records if each.name == OPENER]
    elsewhere = await leader.request("GET", attachment_path(task_id, 1, "annotator", 7))

    assert_status(response, 404, "NOT_FOUND")
    assert _comparable(response) == _comparable(elsewhere)
    assert "steps.pdf" not in response.text
    assert str(task_id) not in response.text
    [line] = told
    assert line.levelno == logging.WARNING
    assert str(task_id) in line.getMessage()
    assert "steps.pdf" not in caplog.text


async def test_a_storage_that_cannot_be_read_is_a_server_error(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 附件不在儲存裡, the other half: a fault is not told as a file that is gone."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    files = stored_files(tmp_path / "uploads")
    for path in files:
        path.chmod(0)

    try:
        response = await leader.request("GET", attachment_path(task_id, 1, "annotator", 0))
    finally:
        for path in files:
            path.chmod(0o600)

    assert_status(response, 500, "INTERNAL_ERROR")
    assert "steps.pdf" not in response.text + caplog.text
    assert str(tmp_path) not in response.text
