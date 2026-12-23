"""Checking what a basic-info save would reset (spec task-settings "改了三組選擇的儲存要先試算並
確認重設"; api-contract §createTaskBasicInfoImpact).

The impact check reads and checks like the save but writes nothing: it lists the sample's
current value and the value after the save when the three choices change, and nothing
when only the name changes. A stale ``revision`` and invalid content are refused the same
way the save refuses them. After a confirmed save the same choice resets nothing.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    impact_path,
    read_detail,
    send,
    version_count,
)

pytestmark = pytest.mark.integration

WIDER = {
    "categories": ["classification", "generation"],
    "outputTypes": ["single_label", "free_text"],
}
"""A choice whose highest dry-run ratio is generation's 0.18."""


def _draft(detail: dict[str, Any], **changes: Any) -> dict[str, Any]:
    body = {
        "revision": detail["revision"],
        "name": detail["name"],
        "categories": detail["categories"],
        "inputType": detail["inputType"],
        "outputTypes": detail["outputTypes"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
    }
    body.update(changes)
    return body


async def _impact(browser: Browser, task_id: uuid.UUID, **changes: Any) -> httpx.Response:
    detail = await read_detail(browser, task_id)
    return await send(browser, "POST", impact_path(task_id), _draft(detail, **changes))


async def test_a_new_category_lists_the_sample_reset_and_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改任務類型後試算列出要重設的抽樣筆數."""
    leader, task_id = await create_task(
        client, account_db, datasetRecordCount=100, samplingValue=30
    )
    before = await read_detail(leader, task_id)

    response = await _impact(leader, task_id, **WIDER)

    assert response.status_code == 200, response.text
    assert "Location" not in response.headers
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.json()["data"] == {
        "resets": [{"setting": "samplingValue", "current": 30, "after": 18}]
    }
    assert await read_detail(leader, task_id) == before
    assert (await stored_task(account_db, task_id)).sampling_value == 30
    assert await version_count(account_db, task_id) == 1


async def test_a_name_change_alone_resets_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只改名稱時沒有重設項."""
    leader, task_id = await create_task(client, account_db, samplingValue=30)

    response = await _impact(leader, task_id, name="A better name")

    assert response.status_code == 200, response.text
    assert response.json()["data"] == {"resets": []}


async def test_the_suggestion_is_clamped_into_the_storable_range(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 換算結果夾在可存的範圍內.

    Three records times 0.18 rounds to 1 and stays at least 1. With two records the only
    storable sample is 1, which the suggestion also clamps to, so nothing is listed.
    """
    three, three_id = await create_task(
        client, account_db, "three@example.com", datasetRecordCount=3, samplingValue=2
    )
    two, two_id = await create_task(
        client, account_db, "two@example.com", datasetRecordCount=2, samplingValue=1
    )

    clamped = await _impact(three, three_id, **WIDER)
    smallest = await _impact(two, two_id, **WIDER)

    assert clamped.json()["data"]["resets"] == [
        {"setting": "samplingValue", "current": 2, "after": 1}
    ]
    assert smallest.json()["data"]["resets"] == []


async def test_a_stale_revision_and_invalid_content_are_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    stale = await _impact(leader, task_id, revision="2026-12-17T03:15:42.123456Z", **WIDER)
    invalid = await _impact(leader, task_id, outputTypes=["free_text"])

    assert_error(stale, 409, "TASK_SETTINGS_CONFLICT")
    body = assert_status(invalid, 400, "TASK_SETTINGS_INVALID")
    assert ("outputTypes.0", "output_outside_category") in [
        (e["field"], e["code"]) for e in body["errors"]
    ]


async def test_after_a_confirmed_save_the_same_choice_resets_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 確認重設後抽樣筆數改成試算的值."""
    leader, task_id = await create_task(
        client, account_db, datasetRecordCount=100, samplingValue=30
    )
    detail = await read_detail(leader, task_id)
    saved = await send(
        leader,
        "PUT",
        basic_info_path(task_id),
        {**_draft(detail, **WIDER), "acknowledgeResets": True},
    )

    again = await _impact(leader, task_id, **WIDER)

    assert saved.status_code == 200, saved.text
    assert (await stored_task(account_db, task_id)).sampling_value == 18
    assert again.json()["data"] == {"resets": []}


async def test_a_label_settings_save_leaves_the_choice_without_resets(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記設定的儲存不重設任何值."""
    leader, task_id = await create_task(client, account_db, samplingValue=30)
    detail = await read_detail(leader, task_id)
    config = detail["config"]
    config["outputs"][0]["config"]["label_options"][0]["name"] = "upbeat"
    saved = await send(
        leader,
        "PUT",
        f"/api/v1/tasks/{task_id}/task-label-config",
        {"revision": detail["revision"], "config": config, "configFileName": None},
    )

    response = await _impact(leader, task_id)

    assert saved.status_code == 200, saved.text
    assert response.json()["data"] == {"resets": []}
    assert (await read_detail(leader, task_id))["outputTypes"] == detail["outputTypes"]
