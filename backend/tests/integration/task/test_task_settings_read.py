"""Reading a task's settings and the settings options (spec task-settings "讀取任務設定只回存著的
設定值與版本", "讀取設定選項看檢視任務詳情那一格"; api-contract §getTaskSettingsDetail,
§getTaskSettingsOptions).

The task is created through ``POST /api/v1/tasks``, so the settings read a real
``config_payload``. The detail is an explicit allowlist of nineteen keys, the same for a
project leader and a reviewer; the options are the creation options of the same language,
whatever the caller's ``task.create`` cell. Real login, real authorization and the real
matrix.
"""

from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.statuses import TaskStatus
from tests.support.profile import set_cell, set_user
from tests.support.task_create import config_for
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_settings import (
    DETAIL_KEYS,
    category_of,
    create_task,
    detail_path,
    fragments,
    options_path,
    read_detail,
    set_status,
    store_fragments,
    stored_payload,
)

pytestmark = pytest.mark.integration


async def test_a_leader_and_a_reviewer_read_the_same_allowlist(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 專案負責人與審核員讀到相同的欄位集合."""
    leader, task_id = await create_task(
        client,
        account_db,
        fieldRoles={"text": "input", "title": "evidence", "label": "output", "skip": "unused"},
        listTitle="title",
    )
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    responses = [await b.request("GET", detail_path(task_id)) for b in (leader, reviewer)]

    for response in responses:
        assert response.status_code == 200, response.text
        assert response.headers["Cache-Control"] == "private, no-store"
        assert response.headers["Content-Language"] == "en"
        assert response.json()["message"] == "Success"
        data = response.json()["data"]
        assert set(data) == DETAIL_KEYS
        assert not [key for key in data if key.endswith("Id")]
    first, second = (r.json()["data"] for r in responses)
    assert first == second
    assert first["name"] == "Sentiment review"
    assert first["categories"] == ["classification"]
    assert first["inputType"] == "single_item"
    assert first["outputTypes"] == ["single_label"]
    assert first["fieldRoles"] == {"text": "input", "title": "evidence", "label": "output"}
    assert first["fieldOrder"] == ["text", "title", "label"]
    assert first["listTitle"] == "title"
    assert first["threadFields"] is None
    assert first["config"] == config_for("single_item", ["single_label"])
    assert first["revision"].endswith("Z") and 1 <= len(first["revision"]) <= 64


async def test_the_thread_columns_and_item_names_are_read_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    thread = {"column": "turns", "text": "a", "speaker": "who", "turnId": None, "replyTo": None}
    leader, task_id = await create_task(
        client,
        account_db,
        inputType="item_pair",
        config=config_for("item_pair", ["single_label"]),
        fieldRoles={"a": "input", "b": "input", "turns": "evidence", "who": "evidence"},
        threadFields=thread,
    )

    data = await read_detail(leader, task_id)

    assert data["threadFields"] == thread
    assert data["config"]["item_names"] == ["Sentence A", "Sentence B"]


async def test_a_task_never_given_a_config_file_name_reads_null(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒上傳過設定檔時檔名是空值."""
    leader, task_id = await create_task(client, account_db)

    assert (await read_detail(leader, task_id))["configFileName"] is None


@pytest.mark.parametrize("status", ["draft", "official_run_in_progress"])
async def test_a_stored_switch_that_is_always_on_reads_as_on(
    client: httpx.AsyncClient, account_db: AsyncSession, status: TaskStatus
) -> None:
    """Scenario: 已發布的任務也讀成開啟 (and a draft)."""
    chosen = ["sequence_tagging", "single_label"]
    leader, task_id = await create_task(
        client,
        account_db,
        categories=[category_of(key) for key in chosen],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    off = {"allow_bypass": False}
    await store_fragments(account_db, task_id, sequence_tagging=off, single_label=off)
    await set_status(account_db, task_id, status)
    before = await stored_payload(account_db, task_id)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    for browser in (leader, reviewer):
        read = fragments((await read_detail(browser, task_id))["config"])
        assert read["sequence_tagging"]["allow_bypass"] is True
        assert read["single_label"]["allow_bypass"] is False

    after = await stored_payload(account_db, task_id)
    assert after == before
    assert after["output_configs"]["sequence_tagging"]["allow_bypass"] is False


async def test_a_deleted_creator_is_named_by_the_short_code_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 建立者帳號已刪除時只回短碼."""
    creator, task_id = await create_task(client, account_db, "gone@example.com")
    other = await sign_in(client, account_db, "b@example.com", Role(task_id, "project_leader"))
    alive = await read_detail(creator, task_id)
    await set_user(
        account_db,
        await user_id_of(account_db, "gone@example.com"),
        anonymized_at=datetime.now(UTC),
        anonymized_code="ABC234",
        is_active=False,
    )

    data = await read_detail(other, task_id)

    assert alive["createdBy"] == {"name": "王小明", "deletedCode": None}
    assert data["createdBy"] == {"name": None, "deletedCode": "ABC234"}
    assert "gone@example.com" not in str(data)


async def test_the_options_equal_the_creation_options_without_the_create_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 新增任務那一格被關掉的專案負責人仍讀得到選項."""
    leader, task_id = await create_task(client, account_db)
    creation = {}
    for locale in ("en", "zh-TW"):
        response = await leader.request(
            "GET", "/api/v1/task-creation-options", headers={"Accept-Language": locale}
        )
        creation[locale] = response.json()["data"]
    await set_cell(matrix_db, "user", "task.create", False)

    for locale in ("en", "zh-TW"):
        response = await leader.request(
            "GET", options_path(task_id), headers={"Accept-Language": locale}
        )
        assert response.status_code == 200, response.text
        assert "Accept-Language" in response.headers["Vary"]
        assert response.headers["Cache-Control"] == "private, no-store"
        assert response.json()["data"] == creation[locale]
    assert creation["en"] != creation["zh-TW"]


async def test_a_reviewer_reads_the_options(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 審核員讀得到設定選項."""
    _, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    response = await reviewer.request("GET", options_path(task_id))

    assert response.status_code == 200, response.text
