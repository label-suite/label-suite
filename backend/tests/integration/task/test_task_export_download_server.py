"""Downloads from a real server: waiting, leaving, and a large file (export-files 6.7)."""

import asyncio
import hashlib
import os
import subprocess
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.export_files import ExportFileStore
from tests.conftest import (
    ALLOWED_ORIGIN,
    TEST_AUTH_SECRET,
    TEST_DATABASE_URL,
    TEST_DATASET_DIGEST_KEY,
)
from tests.integration.uvicorn_process import free_port, scrubbed_env, start_healthy_uvicorn
from tests.support.export_queue import WAIT_SECONDS, held_places, until_waiting
from tests.support.export_states import lose_file
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    app_files,
    audits,
    export_path,
    export_task,
    fetch,
    signed_in,
)

pytestmark = pytest.mark.integration

MEGABYTE = 1024 * 1024
LARGE = 200


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


@asynccontextmanager
async def _served(app: FastAPI) -> AsyncIterator[str]:
    """Run the app in this process behind a real uvicorn; yield its address."""
    port = free_port()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_config=None, access_log=False)
    server = uvicorn.Server(config)
    running = asyncio.create_task(server.serve())
    try:
        async with asyncio.timeout(WAIT_SECONDS):
            while not server.started:  # noqa: ASYNC110 - uvicorn offers no event to wait for
                assert not running.done()
                await asyncio.sleep(0.02)
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        await running


async def test_a_third_download_waits_until_a_place_is_free(
    app: FastAPI, audit_db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> None:
    """Scenario: 第三個下載等前面的核對完."""
    export_id = await add_export(audit_db, task, files)
    async with _served(app) as url, httpx.AsyncClient(base_url=url) as client:
        other = await signed_in(client, "other-one@example.com")
        async with held_places(app) as limiter:
            third = asyncio.create_task(fetch(other, task, export_id))
            await until_waiting(limiter, 1)
            assert limiter.available_tokens == 0
            assert not third.done()
        response = await asyncio.wait_for(third, WAIT_SECONDS)

    assert (response.status_code, response.content) == (200, BODY)


async def test_who_leaves_while_waiting_gives_up_the_place(
    app: FastAPI,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 排隊中離開的請求. Reading the file of who left would log that it is gone."""
    left, kept = await add_export(audit_db, task, files), await add_export(audit_db, task, files)
    await lose_file(audit_db, task, files, left)
    async with _served(app) as url:
        async with (
            httpx.AsyncClient(base_url=url) as leaving,
            httpx.AsyncClient(base_url=url) as staying,
        ):
            first = await signed_in(leaving, "leader-one@example.com")
            second = await signed_in(staying, "other-one@example.com")
            async with held_places(app) as limiter:
                gone = asyncio.create_task(fetch(first, task, left))
                await until_waiting(limiter, 1)
                there = asyncio.create_task(fetch(second, task, kept))
                await until_waiting(limiter, 2)
                gone.cancel()
                await asyncio.gather(gone, return_exceptions=True)
                await leaving.aclose()
                await until_waiting(limiter, 2)
            response = await asyncio.wait_for(there, WAIT_SECONDS)

    assert (response.status_code, response.content) == (200, BODY)
    assert "TASK_EXPORT_DAMAGED" not in caplog.text
    assert [entry[:2] for entry in await audits(audit_db)] == [
        ("task_export.downloaded", task.other)
    ]


def _resident(server: subprocess.Popen[str]) -> int:
    """Return the memory of the server process in bytes."""
    listed = subprocess.run(  # noqa: S603 - fixed argv, no shell
        ["/bin/ps", "-o", "rss=", "-p", str(server.pid)],
        capture_output=True,
        text=True,
        check=True,
    )
    return int(listed.stdout) * 1024


async def test_a_large_file_does_not_need_its_size_in_memory(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore, tmp_path: Path
) -> None:
    """Scenario: 大檔不佔用等量的記憶體."""
    small = await add_export(audit_db, task, files)
    body = os.urandom(MEGABYTE) * LARGE
    large = await add_export(audit_db, task, files, body=body)
    digest = hashlib.sha256(body).hexdigest()
    env = scrubbed_env(
        tmp_path,
        ALLOWED_ORIGIN,
        SQLITE_PATH=str(tmp_path / "test.db"),
        UPLOAD_STORAGE_ROOT=str(files.root),
        AUTH_SECRET=TEST_AUTH_SECRET,
        DATASET_DIGEST_KEY=TEST_DATASET_DIGEST_KEY,
        CORS_ALLOW_CREDENTIALS="true",
        **({} if TEST_DATABASE_URL is None else {"DATABASE_URL": TEST_DATABASE_URL}),
    )
    server, url = await asyncio.to_thread(
        start_healthy_uvicorn, "app.main:create_app", env, tmp_path / "uvicorn.log"
    )
    try:
        async with httpx.AsyncClient(base_url=url, timeout=60) as client:
            other = await signed_in(client, "other-one@example.com")
            assert (await fetch(other, task, small)).content == BODY
            before = most = _resident(server)
            got, size = hashlib.sha256(), 0
            cookies = "; ".join(f"{name}={value}" for name, value in other.cookies.items())
            async with client.stream(
                "GET", export_path(task.task_id, large), headers={"Cookie": cookies}
            ) as response:
                assert response.status_code == 200
                async for block in response.aiter_bytes(16 * MEGABYTE):
                    got.update(block)
                    size += len(block)
                    most = max(most, _resident(server))
    finally:
        server.terminate()
        server.wait(timeout=30)

    assert (size, got.hexdigest()) == (LARGE * MEGABYTE, digest)
    assert most - before < 50 * MEGABYTE
