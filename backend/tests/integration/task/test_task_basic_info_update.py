"""Saving a task's basic info (spec task-settings "儲存基本資料一次寫入整個區塊並依新選擇調整標記
設定", "一次儲存全有或全無且過時的版本被拒"; api-contract §updateTaskBasicInfo).

The whole section is written at once: the name, the three choices, the column roles and
the thread columns. A new choice keeps the fragments of output types still chosen, drops
the others, adds declared defaults in the request's language and resets the item names of
a new input type; no single task type is ever stored. A change of the three choices that
resets the sample needs ``acknowledgeResets``. A save that changes nothing writes nothing;
a name-only save writes the task without a new configuration version.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, default_settings
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_create import config_for, fragment
from tests.support.task_list import stored_task
from tests.support.task_settings import (
    RULES,
    basic_info_path,
    category_of,
    create_task,
    detail_path,
    label_config_path,
    read_detail,
    send,
    store_fragments,
    version_count,
)

pytestmark = pytest.mark.integration

THREAD = {"column": "turns", "text": "text", "speaker": None, "turnId": None, "replyTo": None}
ROLES = {"text": "input", "label": "output", "turns": "evidence", "title": "evidence"}


def _body(detail: dict[str, Any], **changes: Any) -> dict[str, Any]:
    body = {
        "revision": detail["revision"],
        "name": detail["name"],
        "categories": detail["categories"],
        "inputType": detail["inputType"],
        "outputTypes": detail["outputTypes"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
        "acknowledgeResets": False,
    }
    body.update(changes)
    return body


async def _save(
    browser: Browser, task_id: uuid.UUID, locale: str = "en", **changes: Any
) -> httpx.Response:
    detail = await read_detail(browser, task_id)
    headers = {"Accept-Language": locale}
    return await send(
        browser, "PUT", basic_info_path(task_id), _body(detail, **changes), headers=headers
    )


async def test_cancelling_the_thread_proposal_stores_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 取消提議後存成「沒有」."""
    leader, task_id = await create_task(client, account_db, fieldRoles=ROLES, threadFields=THREAD)

    response = await _save(leader, task_id, threadFields=None)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["threadFields"] is None
    assert (await read_detail(leader, task_id))["threadFields"] is None


async def test_adding_an_output_keeps_the_stored_one_and_defaults_the_new_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改輸出類型後結果與匯出讀目前的選擇."""
    leader, task_id = await create_task(client, account_db)

    response = await _save(
        leader,
        task_id,
        categories=["classification", "generation"],
        outputTypes=["single_label", "free_text"],
        acknowledgeResets=True,
    )

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    entry = OUTPUT_SETTINGS_CATALOG.declaration("free_text")
    assert data["outputTypes"] == ["single_label", "free_text"]
    assert data["config"]["outputs"] == [
        {"type": "single_label", "config": fragment("single_label")},
        {"type": "free_text", "config": default_settings(entry, RULES.config.common, "en")},
    ]
    assert "taskType" not in data and "taskType" not in response.text
    assert await read_detail(leader, task_id) == data
    assert (await stored_task(account_db, task_id)).sampling_value == 18


async def test_dropping_an_output_keeps_only_the_stored_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 取消的輸出類型設定被移除."""
    chosen = ["single_label", "free_text"]
    leader, task_id = await create_task(
        client,
        account_db,
        categories=["classification", "generation"],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )

    response = await _save(
        leader,
        task_id,
        categories=["generation"],
        outputTypes=["free_text"],
        acknowledgeResets=True,
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["config"]["outputs"] == [
        {"type": "free_text", "config": fragment("free_text")}
    ]


async def test_a_new_output_takes_its_text_defaults_in_the_request_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await _save(
        leader,
        task_id,
        "zh-TW",
        categories=["classification", "generation"],
        outputTypes=["single_label", "free_text"],
        acknowledgeResets=True,
    )

    entry = OUTPUT_SETTINGS_CATALOG.declaration("free_text")
    added = response.json()["data"]["config"]["outputs"][1]["config"]
    assert added == default_settings(entry, RULES.config.common, "zh-TW")


async def test_a_new_input_type_resets_the_item_names(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(
        client, account_db, fieldRoles={"a": "input", "b": "evidence", "label": "output"}
    )

    response = await _save(
        leader,
        task_id,
        inputType="item_pair",
        fieldRoles={"a": "input", "b": "input", "label": "output"},
        acknowledgeResets=True,
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["config"]["item_names"] == ["", ""]


@pytest.mark.parametrize(
    ("changes", "field", "code"),
    [
        ({"fieldRoles": {**ROLES, "new": "evidence"}}, "fieldRoles.4", "not_a_column"),
        ({"fieldRoles": {**ROLES, "title": "output"}}, "listTitle", "role_not_allowed"),
        ({"listTitle": "note"}, "listTitle", "not_a_column"),
        ({"fieldRoles": {**ROLES, "title": "unused"}}, "listTitle", "list_title_column"),
        (
            {"inputType": "item_pair", "acknowledgeResets": True},
            "fieldRoles",
            "input_count_mismatch",
        ),
    ],
)
async def test_column_problems_are_refused_without_the_name(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    changes: dict[str, Any],
    field: str,
    code: str,
) -> None:
    """Scenarios: 欄位不在可公開的範圍; 清單標題和用途一起存;
    輸入欄位數不合輸入類型."""
    leader, task_id = await create_task(client, account_db, fieldRoles=ROLES, listTitle="title")
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, **changes)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert (field, code) in [(e["field"], e["code"]) for e in body["errors"]]
    for column in ("new", "title", "note"):
        assert all(column != e["field"] for e in body["errors"])
    assert await read_detail(leader, task_id) == before


async def test_the_list_title_is_saved_with_the_roles(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 清單標題和用途一起存."""
    leader, task_id = await create_task(client, account_db, fieldRoles=ROLES, listTitle="title")

    for title in ("text", None):
        response = await _save(leader, task_id, listTitle=title)

        assert response.status_code == 200, response.text
        assert (await read_detail(leader, task_id))["listTitle"] == title


async def test_a_page_that_does_not_know_the_list_title_yet_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有更新的舊畫面送出."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    body = _body(before, name="A better name")
    del body["listTitle"]

    response = await send(leader, "PUT", basic_info_path(task_id), body)

    error = assert_status(response, 422, "VALIDATION_FAILED")
    assert [(e["field"], e["code"]) for e in error["errors"]] == [("listTitle", "missing")]
    assert await read_detail(leader, task_id) == before


async def test_one_bad_part_writes_nothing_at_all(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一次儲存是全有或全無."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(
        leader, task_id, name="A better name", outputTypes=["free_text"], acknowledgeResets=True
    )

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert ("outputTypes.0", "output_outside_category") in [
        (e["field"], e["code"]) for e in body["errors"]
    ]
    after = await read_detail(leader, task_id)
    for key in ("name", "categories", "inputType", "outputTypes", "revision"):
        assert after[key] == before[key]


async def test_sending_back_what_was_read_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 完全沒有改變的儲存不更新最近更新時間."""
    leader, task_id = await create_task(client, account_db, fieldRoles=ROLES, threadFields=THREAD)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == before
    assert await version_count(account_db, task_id) == 1


async def test_a_name_only_save_writes_the_task_without_a_version(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, name="A better name")

    data = response.json()["data"]
    assert response.status_code == 200, response.text
    assert data["name"] == "A better name"
    assert data["updatedAt"] != before["updatedAt"]
    assert data["revision"] != before["revision"]
    assert data["config"] == before["config"]
    assert await version_count(account_db, task_id) == 1


async def test_an_old_switch_that_reads_as_on_is_no_change_of_the_settings(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只差在這個值時不多設定版本."""
    chosen = ["sequence_tagging"]
    leader, task_id = await create_task(
        client,
        account_db,
        categories=[category_of(chosen[0])],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    await store_fragments(account_db, task_id, sequence_tagging={"allow_bypass": False})
    version = (await stored_task(account_db, task_id)).current_config_version_id

    renamed = await _save(leader, task_id, name="A better name")
    read = await read_detail(leader, task_id)
    body = {"revision": read["revision"], "config": read["config"], "configFileName": None}
    unchanged = await send(leader, "PUT", label_config_path(task_id), body)

    assert renamed.status_code == 200, renamed.text
    assert unchanged.status_code == 200, unchanged.text
    assert unchanged.json()["data"] == read
    assert read["name"] == "A better name"
    assert read["config"] == config_for("single_item", chosen)
    assert await version_count(account_db, task_id) == 1
    assert (await stored_task(account_db, task_id)).current_config_version_id == version


async def test_a_reset_without_acknowledgement_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有確認重設就儲存被拒."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(
        leader,
        task_id,
        name="A better name",
        categories=["classification", "generation"],
        outputTypes=["single_label", "free_text"],
    )

    assert_error(response, 409, "TASK_SETTINGS_RESET_UNCONFIRMED")
    assert await read_detail(leader, task_id) == before
    assert (await stored_task(account_db, task_id)).sampling_value == 12
    assert await version_count(account_db, task_id) == 1
    assert (await leader.request("GET", detail_path(task_id))).status_code == 200


TURNS = {
    "column": "turns",
    "text": "text",
    "speaker": "speaker",
    "turnId": None,
    "replyTo": None,
}


async def test_a_dialogue_task_can_be_renamed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串任務改名稱存得起來."""
    leader, task_id = await create_task(
        client, account_db, fieldRoles={"turns": "input"}, threadFields=TURNS
    )

    response = await _save(leader, task_id, name="Renamed")

    assert response.status_code == 200, response.text
    stored = await read_detail(leader, task_id)
    assert (stored["name"], stored["threadFields"]) == ("Renamed", TURNS)


async def test_a_thread_column_that_goes_unused_is_the_only_problem(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串的欄位改成不使用."""
    roles = {"turns": "input", "note": "evidence"}
    leader, task_id = await create_task(client, account_db, fieldRoles=roles, threadFields=TURNS)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, fieldRoles={"turns": "unused", "note": "input"})

    assert response.status_code == 400, response.text
    body = response.json()
    assert body["code"] == "TASK_SETTINGS_INVALID"
    assert [(e["field"], e["code"]) for e in body["errors"]] == [
        ("threadFields.column", "not_a_column")
    ]
    assert await read_detail(leader, task_id) == before
