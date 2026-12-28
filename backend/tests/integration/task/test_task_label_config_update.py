"""Saving a task's label settings (spec task-settings "儲存標記設定以存著的選擇檢查整份設定並保留
設定檔檔名"; api-contract §updateTaskLabelConfig).

The whole configuration is checked against the stored input and output types and stored
in the stored output order; only the last path segment of a file name is kept and
``null`` keeps the stored one. The three choices and the sample never change, and a save
that changes nothing writes nothing. Real login and the real authorization.
"""

import copy
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_create import config_for
from tests.support.task_list import stored_task
from tests.support.task_settings import (
    category_of,
    create_task,
    label_config_path,
    read_detail,
    send,
    set_status,
    stored_payload,
    version_count,
)

pytestmark = pytest.mark.integration


async def _save(
    browser: Browser, task_id: uuid.UUID, config: dict[str, Any], file_name: str | None
) -> httpx.Response:
    revision = (await read_detail(browser, task_id))["revision"]
    body = {"revision": revision, "config": config, "configFileName": file_name}
    return await send(browser, "PUT", label_config_path(task_id), body)


def _renamed(config: dict[str, Any], name: str) -> dict[str, Any]:
    changed = copy.deepcopy(config)
    changed["outputs"][0]["config"]["label_options"][0]["name"] = name
    return changed


async def test_the_file_name_keeps_its_last_segment_and_null_keeps_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S341] Scenarios: 上傳的設定檔檔名在儲存後寫入; 之後手動改設定仍保留檔名."""
    leader, task_id = await create_task(client, account_db)
    config = config_for("single_item", ["single_label"])

    first = await _save(leader, task_id, _renamed(config, "upbeat"), "configs/labels.yaml")
    second = await _save(leader, task_id, _renamed(config, "cheerful"), None)

    assert first.status_code == 200, first.text
    assert first.json()["data"]["configFileName"] == "labels.yaml"
    assert second.status_code == 200, second.text
    data = second.json()["data"]
    assert data["configFileName"] == "labels.yaml"
    assert data["config"] == _renamed(config, "cheerful")
    assert second.headers["Cache-Control"] == "private, no-store"
    assert data == await read_detail(leader, task_id)
    assert await version_count(account_db, task_id) == 3


async def test_a_task_never_given_a_file_name_keeps_null(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await _save(
        leader, task_id, _renamed(config_for("single_item", ["single_label"]), "x"), None
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["configFileName"] is None


async def test_a_file_name_with_a_control_character_is_refused_without_echo(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 檔名不合規則時不回送檔名."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    name = "secret\x07labels.yaml"

    response = await _save(leader, task_id, config_for("single_item", ["single_label"]), name)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert body["errors"] == [
        {
            "location": "body",
            "field": "configFileName",
            "code": "invalid_characters",
            "message": body["errors"][0]["message"],
        }
    ]
    assert "secret" not in response.text
    assert await read_detail(leader, task_id) == before


async def test_a_config_missing_an_output_type_is_refused_and_nothing_is_written(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記設定少了輸出類型被平台拒絕."""
    chosen = ["single_label", "free_text"]
    leader, task_id = await create_task(
        client,
        account_db,
        categories=["classification", "generation"],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    before = await read_detail(leader, task_id)
    one = config_for("single_item", ["single_label"])

    response = await _save(leader, task_id, one, None)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert {(e["field"], e["code"]) for e in body["errors"]} == {
        ("config.outputs", "selection_mismatch")
    }
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def _with_dimension(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> tuple[Browser, uuid.UUID, dict[str, Any]]:
    """Create a draft with one dimension from 1 to 6; also return it with a step of 7."""
    chosen = ["single_dimension"]
    config = config_for("single_item", chosen)
    leader, task_id = await create_task(
        client,
        account_db,
        categories=[category_of(chosen[0])],
        outputTypes=chosen,
        config=config,
    )
    too_large = copy.deepcopy(config)
    too_large["outputs"][0]["config"]["step"] = 7
    return leader, task_id, too_large


async def test_a_step_larger_than_the_range_is_refused_and_nothing_is_written(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 儲存任務設定時間距過大回 400."""
    leader, task_id, too_large = await _with_dimension(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, too_large, None)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert [(e["location"], e["field"], e["code"]) for e in body["errors"]] == [
        ("body", "config.outputs.0.config.step", "step_exceeds_range")
    ]
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def test_a_task_past_draft_does_not_check_the_step_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已離開草稿的任務儲存不重新檢查."""
    leader, task_id, too_large = await _with_dimension(client, account_db)
    await set_status(account_db, task_id, "official_run_in_progress")
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, too_large, None)

    assert_status(response, 409, "TASK_NOT_DRAFT")
    assert "step_exceeds_range" not in response.text
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def _with_entities(
    client: httpx.AsyncClient, account_db: AsyncSession, bypass: bool | None
) -> tuple[Browser, uuid.UUID, dict[str, Any]]:
    """Create a draft of entity recognition; also return it renamed and with ``bypass``."""
    chosen = ["entity_recognition"]
    config = config_for("single_item", chosen)
    leader, task_id = await create_task(
        client,
        account_db,
        categories=[category_of(chosen[0])],
        outputTypes=chosen,
        config=config,
    )
    changed = copy.deepcopy(config)
    fragment = changed["outputs"][0]["config"]
    fragment["entities"][0]["name"] = "renamed"
    fragment["allow_bypass"] = bypass
    return leader, task_id, changed


async def test_a_switch_that_is_always_on_is_saved_as_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 儲存時送關閉也存成開啟."""
    leader, task_id, changed = await _with_entities(client, account_db, False)

    response = await _save(leader, task_id, changed, None)

    assert response.status_code == 200, response.text
    expected = copy.deepcopy(changed["outputs"][0]["config"])
    expected["allow_bypass"] = True
    assert response.json()["data"]["config"]["outputs"][0]["config"] == expected
    assert await read_detail(leader, task_id) == response.json()["data"]
    stored = await stored_payload(account_db, task_id)
    assert stored["output_configs"]["entity_recognition"] == expected


async def test_an_always_on_switch_that_is_no_boolean_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 儲存時型別不對照樣拒絕."""
    leader, task_id, changed = await _with_entities(client, account_db, None)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, changed, None)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert [(e["field"], e["code"]) for e in body["errors"]] == [
        ("config.outputs.0.config.allow_bypass", "wrong_type")
    ]
    assert await read_detail(leader, task_id) == before


async def test_a_task_past_draft_cannot_be_changed_by_saving_the_switch_as_off(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已離開草稿的任務不能藉儲存改動."""
    leader, task_id, changed = await _with_entities(client, account_db, False)
    await set_status(account_db, task_id, "official_run_in_progress")
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, changed, None)

    assert_status(response, 409, "TASK_NOT_DRAFT")
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def test_the_outputs_are_stored_in_the_stored_order(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    chosen = ["single_label", "free_text"]
    leader, task_id = await create_task(
        client,
        account_db,
        categories=["classification", "generation"],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    reversed_config = config_for("single_item", list(reversed(chosen)))
    reversed_config["outputs"][1]["config"]["label_options"][0]["name"] = "upbeat"

    response = await _save(leader, task_id, reversed_config, None)

    assert response.status_code == 200, response.text
    assert [o["type"] for o in response.json()["data"]["config"]["outputs"]] == chosen


async def test_a_label_config_save_resets_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記設定的儲存不重設任何值 (the stored half)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(
        leader, task_id, _renamed(config_for("single_item", ["single_label"]), "x"), None
    )

    data = response.json()["data"]
    for key in ("name", "categories", "inputType", "outputTypes", "fieldRoles", "threadFields"):
        assert data[key] == before[key]
    assert (await stored_task(account_db, task_id)).sampling_value == 12


async def test_a_save_that_changes_nothing_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, before["config"], None)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == before
    assert await version_count(account_db, task_id) == 1
