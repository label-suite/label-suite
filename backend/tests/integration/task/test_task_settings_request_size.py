"""The task-settings writes read a bounded JSON body after authorization (spec task-settings
"一次儲存全有或全無且過時的版本被拒", "沒有編輯權的人送壞掉的內容仍只得到無權限"; design D2;
api-contract §共用契約「body 的讀取」「錯誤的判定順序」).

A body over 2 MiB, read or only declared, is a JSON ``413``; exactly 2 MiB is read. A
caller without the edit cell gets ``403`` before any byte is read, whatever the body. An
undeclared field is ``422``. Nothing is written by any refusal.
"""

import json
import uuid
from collections.abc import AsyncIterator, Callable

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import config_for
from tests.support.task_list import Role, sign_in
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    impact_path,
    label_config_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    version_count,
)

pytestmark = pytest.mark.integration

LIMIT = 2 * 1024 * 1024
JSON_HEADERS = {"Content-Type": "application/json", "Accept-Language": "en"}
WRITES: list[Callable[[uuid.UUID], str]] = [
    impact_path,
    basic_info_path,
    label_config_path,
    sampling_path,
    roster_path,
]


def _padded(revision: str, size: int) -> bytes:
    """A valid label-settings body padded with trailing JSON whitespace to ``size`` bytes."""
    config = config_for("single_item", ["single_label"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = "upbeat"
    text = json.dumps({"revision": revision, "config": config, "configFileName": None})
    return (text + " " * (size - len(text.encode()))).encode()


async def _put(
    browser: Browser, path: str, content: bytes | AsyncIterator[bytes], **headers: str
) -> httpx.Response:
    """Send ``content`` with the write's own method: the impact check is a ``POST``."""
    method = "POST" if path.endswith("-impacts") else "PUT"
    return await browser.request(
        method, path, csrf=True, content=content, headers={**JSON_HEADERS, **headers}
    )


async def test_a_body_of_exactly_the_limit_is_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    revision = (await read_detail(leader, task_id))["revision"]

    response = await _put(leader, label_config_path(task_id), _padded(revision, LIMIT))

    assert response.status_code == 200, response.text


@pytest.mark.parametrize("path", WRITES)
async def test_one_byte_over_the_limit_is_a_json_413(
    client: httpx.AsyncClient, account_db: AsyncSession, path: Callable[[uuid.UUID], str]
) -> None:
    """Scenario: 內容太大時不寫入."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _put(leader, path(task_id), b" " * (LIMIT + 1))

    assert_error(response, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
    assert response.headers["Content-Type"].startswith("application/json")
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def test_a_declared_length_over_the_limit_is_413_before_reading(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    async def body() -> AsyncIterator[bytes]:
        yield b"{}"

    response = await _put(
        leader, label_config_path(task_id), body(), **{"Content-Length": str(LIMIT + 1)}
    )

    assert_error(response, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")


@pytest.mark.parametrize("path", WRITES)
async def test_a_reviewer_gets_403_for_an_oversized_or_broken_body(
    client: httpx.AsyncClient, account_db: AsyncSession, path: Callable[[uuid.UUID], str]
) -> None:
    """Scenario: 沒有編輯權的人送壞掉的內容仍只得到無權限."""
    _, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    broken = await _put(reviewer, path(task_id), b"not json")
    oversized = await _put(reviewer, path(task_id), b" " * (LIMIT + 1))

    assert_error(broken, 403, "PERMISSION_DENIED")
    assert_error(oversized, 403, "PERMISSION_DENIED")


async def test_an_undeclared_field_or_broken_json_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 未宣告的欄位被拒 (the label settings)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    body = {
        "revision": before["revision"],
        "config": before["config"],
        "configFileName": None,
        "taskType": "x",
    }

    extra = await send(leader, "PUT", label_config_path(task_id), body)
    broken = await _put(leader, label_config_path(task_id), b"{")
    declared = {key: value for key, value in body.items() if key != "taskType"}
    long_revision = await send(
        leader, "PUT", label_config_path(task_id), {**declared, "revision": "x" * 65}
    )

    extra_body = assert_error(extra, 422, "VALIDATION_FAILED")
    assert [(e["field"], e["code"]) for e in extra_body["errors"]] == [("", "extra_forbidden")]
    assert "taskType" not in extra.text
    assert_error(broken, 422, "VALIDATION_FAILED")
    assert_error(long_revision, 422, "VALIDATION_FAILED")
    assert await read_detail(leader, task_id) == before
