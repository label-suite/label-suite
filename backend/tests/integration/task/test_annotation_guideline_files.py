"""Opening a file of the instructions in the workspace (spec annotation-guideline-files "標記員
只讀得到那一回合的標記員說明", "不能讀的檔案都是同一個找不到", "只有 PDF 可以在頁面裡直接載入").

The files are in the real storage. What an annotator must not learn from any of it is in
``test_annotation_guideline_isolation.py``.
"""

import io
import uuid
from collections.abc import MutableMapping
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from starlette.requests import ClientDisconnect

from app.modules.task.creation_options import GUIDELINE_ATTACHMENT_MAX_BYTES
from app.modules.task.router.guideline_files import GuidelineFileResponse
from app.modules.task.service import GuidelineAttachmentFile
from tests.support.annotation_guideline import FILES, asset, open_file, stored_asset
from tests.support.annotation_list import set_task
from tests.support.annotation_workspace import (
    Workspace,
    add_workspace,
    part_path,
    save_guideline,
)
from tests.support.avatars import JPEG, WEBP, png
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_create import MARKDOWN, PDF, stored_files
from tests.support.task_list import BASE_TIME, Role, set_task_cell, sign_in, user_id_of
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"
LOST = PDF + b"% lost"


async def _with_files(
    client: httpx.AsyncClient, db: AsyncSession, root: Path, *files: tuple[str, bytes]
) -> Workspace:
    """Return the caller's workspace in a round whose instructions have these files."""
    mine = await add_workspace(client, db, email=CALLER)
    assets = [stored_asset(root, mine.task.id, name, content) for name, content in files]
    await save_guideline(db, mine.task.id, annotator="", annotator_guideline_assets=assets)
    await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine


@pytest.fixture
def uploads(tmp_path: Path) -> Path:
    """Return the upload storage's root of the app under test."""
    return tmp_path / "uploads"


# --- 每一種檔案 -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "content", "content_type", "shown"),
    [
        ("guide.pdf", PDF, "application/pdf", "inline"),
        ("guide.png", png(), "image/png", "attachment"),
        ("guide.jpg", JPEG, "image/jpeg", "attachment"),
        ("guide.webp", WEBP, "image/webp", "attachment"),
        ("guide.md", MARKDOWN, "text/markdown; charset=utf-8", "attachment"),
    ],
)
async def test_every_type_is_sent_as_it_was_uploaded(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    uploads: Path,
    name: str,
    content: bytes,
    content_type: str,
    shown: str,
) -> None:
    """Scenario: 每一種類型的標頭."""
    mine = await _with_files(client, account_db, uploads, (name, content))

    response = await open_file(mine)

    assert response.status_code == 200, response.text
    assert response.content == content
    headers = response.headers
    assert headers["Content-Type"] == content_type
    assert headers["Content-Disposition"] == f"{shown}; filename*=UTF-8''{name}"
    assert headers["Content-Length"] == str(len(content))
    assert headers["Cache-Control"] == "private, no-store"
    assert headers["X-Content-Type-Options"] == "nosniff"
    assert "ETag" not in headers


async def test_a_file_name_cannot_break_out_of_its_header(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 每一種類型的標頭: Chinese, quotes and a line break in the name."""
    mine = await add_workspace(client, account_db, email=CALLER)
    stored = stored_asset(uploads, mine.task.id, "x.pdf", PDF)
    named = stored | {"filename": '標記 "準則"\r\nX-Evil: 1.pdf'}
    await save_guideline(account_db, mine.task.id, annotator="", annotator_guideline_assets=[named])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    response = await open_file(mine)

    assert response.status_code == 200
    assert response.headers["Content-Disposition"] == (
        "inline; filename*=UTF-8''"
        "%E6%A8%99%E8%A8%98%20%22%E6%BA%96%E5%89%87%22%0D%0AX-Evil%3A%201.pdf"
    )
    assert "X-Evil" not in response.headers


@pytest.mark.parametrize("stored_as", ["text/html", "image/svg+xml"])
async def test_a_type_nobody_knows_is_a_download_of_plain_bytes(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path, stored_as: str
) -> None:
    """Scenario: 不認得的類型: never a page."""
    mine = await add_workspace(client, account_db, email=CALLER)
    stored = stored_asset(uploads, mine.task.id, "x.md", b"<script>1</script>")
    page = stored | {"filename": "x.html", "media_type": stored_as}
    await save_guideline(account_db, mine.task.id, annotator="", annotator_guideline_assets=[page])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    response = await open_file(mine)

    assert response.status_code == 200
    assert response.headers["Content-Type"] == "application/octet-stream"
    assert response.headers["Content-Disposition"] == "attachment; filename*=UTF-8''x.html"
    assert response.headers["X-Content-Type-Options"] == "nosniff"


async def test_the_largest_file_arrives_whole(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    content = b"%PDF-" + bytes(range(256)) * (GUIDELINE_ATTACHMENT_MAX_BYTES // 256)
    content = content[:GUIDELINE_ATTACHMENT_MAX_BYTES]
    mine = await _with_files(client, account_db, uploads, ("large.pdf", content))

    response = await open_file(mine)

    assert response.headers["Content-Length"] == str(GUIDELINE_ATTACHMENT_MAX_BYTES)
    assert response.content == content


async def test_a_file_is_closed_when_the_client_goes_away() -> None:
    """Scenario: PDF 不下載兩次: whoever only looks at the headers leaves nothing open."""
    for version in ("2.4", "2.0"):
        stream = io.BytesIO(b"%PDF-" + bytes(1 << 20))
        file = GuidelineAttachmentFile(stream, "guide.pdf", "application/pdf", 5 + (1 << 20))
        sent: list[str] = []

        async def receive() -> MutableMapping[str, Any]:
            return {"type": "http.disconnect"}

        async def send(message: MutableMapping[str, Any], sent: list[str] = sent) -> None:
            sent.append(message["type"])
            if message["type"] == "http.response.body":
                raise OSError

        scope = {"type": "http", "asgi": {"spec_version": version}}
        try:
            await GuidelineFileResponse(file, inline=True)(scope, receive, send)
        except (ClientDisconnect, ExceptionGroup, OSError):
            pass

        assert stream.closed
        assert sent.count("http.response.body") <= 1


# --- 不能讀的 -------------------------------------------------------------------------


def _lose(root: Path, content: bytes) -> None:
    """Take the one file with this content out of the storage."""
    [path] = [each for each in stored_files(root) if each.read_bytes() == content]
    path.unlink()


def _same(response: httpx.Response) -> tuple[dict[str, Any], list[str]]:
    """Assert the one ``404`` and return what every other one has to be equal to."""
    body: dict[str, Any] = assert_status(response, 404, "NOT_FOUND")
    kept = {key: value for key, value in body.items() if key not in ("traceId", "timestamp")}
    return kept, sorted(response.headers)


async def test_whatever_cannot_be_read_is_the_same_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenarios: 每一種不能讀的情況; 開檔案時發現說明換了版本."""
    db = account_db
    files = (("guide.pdf", PDF), ("gone.pdf", LOST))
    mine = await _with_files(client, db, uploads, *files)
    pinned = (await mine.frame())["guidelineId"]
    foreign = await add_workspace(client, db, email="other@example.com")
    await save_guideline(db, foreign.task.id, annotator="Another task's.")
    await add_trial_round(db, foreign.task.id, holders=[foreign.member])
    theirs = (await foreign.frame())["guidelineId"]
    assert (await open_file(mine, 1, pinned)).content == LOST
    _lose(uploads, LOST)

    told = [
        _same(await open_file(mine, index, version))
        for index, version in (
            (1, pinned),
            (2, pinned),
            (-1, pinned),
            ("01", pinned),
            ("x", pinned),
            ("٠", pinned),
            (99_999_999_999, pinned),
            (0, theirs),
            (0, uuid.uuid4()),
            (0, "not-an-id"),
            (0, ""),
        )
    ]
    told.append(_same(await mine.ask(f"{FILES}/0")))
    told.append(_same(await open_file(mine, 0, pinned, runType="official_run")))
    told.append(
        _same(
            await mine.browser.request(
                "GET",
                part_path(mine.task.id, f"{FILES}/0", "reviewer"),
                params={"runType": "dry_run", "guidelineId": pinned},
                headers={"Accept-Language": "en"},
            )
        )
    )
    outsider = await sign_in(client, db, "o@example.com")
    idle = await sign_in(client, db, "i@example.com", Role(mine.task.id, "annotator"))
    for browser in (outsider, idle):
        told.append(_same(await open_file(Workspace(mine.task, browser, mine.member), 0, pinned)))
    nowhere = part_path(uuid.uuid4(), f"{FILES}/0")
    told.append(
        _same(
            await mine.browser.request(
                "GET",
                nowhere,
                params={"runType": "dry_run", "guidelineId": pinned},
                headers={"Accept-Language": "en"},
            )
        )
    )
    by = await user_id_of(db, CALLER)
    assert (await open_file(mine, 0, pinned)).status_code == 200
    await set_task(db, mine.task.id, archived_at=BASE_TIME, archived_by_user_id=by)
    told.append(_same(await open_file(mine, 0, pinned)))

    assert all(each == told[0] for each in told)


async def test_who_is_refused_before_anything_is_looked_at(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    uploads: Path,
) -> None:
    """Scenario: 沒有登入、權限關掉與形狀不對."""
    mine = await _with_files(client, account_db, uploads, ("guide.pdf", PDF))
    pinned = (await mine.frame())["guidelineId"]
    outsider = await sign_in(client, account_db, "o@example.com")
    path = part_path(mine.task.id, f"{FILES}/0")

    nobody = await open_file(Workspace(mine.task, Browser(client), mine.member), 0, pinned)
    shapeless = [
        await browser.request("GET", path, params={"guidelineId": pinned})
        for browser in (mine.browser, outsider)
    ]
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", allowed=False)

    assert_status(nobody, 401, "AUTH_REQUIRED")
    assert_status(shapeless[0], 422, "VALIDATION_FAILED")
    assert_status(shapeless[1], 404, "NOT_FOUND")
    assert_status(await open_file(mine, 0, pinned), 403, "PERMISSION_DENIED")


def test_the_document_demands_the_version_a_file_belongs_to(app: FastAPI) -> None:
    """Left out it is only not found, but nobody should write a request without it."""
    paths = app.openapi()["paths"]
    [path] = [each for each in paths if f"/{FILES}/" in each]
    found = [each for each in paths[path]["get"]["parameters"] if each["name"] == "guidelineId"]

    assert [(each["in"], each["required"], each["schema"]) for each in found] == [
        ("query", True, {"type": "string"})
    ]


async def test_a_storage_that_cannot_be_read_is_a_fault(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    uploads: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 儲存故障."""
    mine = await _with_files(client, account_db, uploads, ("CANARY-guide.pdf", PDF))
    [path] = stored_files(uploads)
    pinned = (await mine.frame())["guidelineId"]
    path.chmod(0)

    try:
        response = await open_file(mine, 0, pinned)
    finally:
        path.chmod(0o600)

    body = assert_status(response, 500, "INTERNAL_ERROR")
    assert body["traceId"]
    assert "CANARY" not in response.text + caplog.text
    assert str(uploads) not in response.text


async def test_a_new_version_leaves_the_files_of_the_round_alone(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 另存新版之後: the files stay those of the round, and the new one is not there."""
    mine = await _with_files(client, account_db, uploads, ("old.pdf", PDF))
    frame, before = await mine.frame(), await open_file(mine)
    await save_guideline(
        account_db,
        mine.task.id,
        annotator="CANARY",
        annotator_guideline_assets=[asset("CANARY-1.pdf"), asset("CANARY-2.pdf")],
    )

    after = await open_file(mine)

    assert await mine.frame() == frame
    assert (after.content, dict(after.headers) | {"x-correlation-id": ""}) == (
        before.content,
        dict(before.headers) | {"x-correlation-id": ""},
    )
    assert _same(await open_file(mine, 1))
