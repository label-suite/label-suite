"""Which switches the creation options and the settings options say cannot be turned off
(spec task-creation "建立選項說出哪些開關固定開啟"; api-contract §固定開啟的欄位).

``alwaysOn`` belongs to every ``boolean`` field and to no other kind, does not follow the
language and is the same in both responses. Real login and the real matrix.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.task_settings import create_task, options_path

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"
BYPASS_IS_FIXED = {
    "single_label": False,
    "multi_label": False,
    "single_dimension": False,
    "multi_dimension": False,
    "sequence_tagging": True,
    "entity_recognition": True,
    "relation_identification": True,
    "free_text": False,
}


async def _fields(browser: Browser, path: str, locale: str) -> dict[str, list[dict[str, Any]]]:
    """Return each output type's settings fields as the response lists them."""
    response = await browser.request("GET", path, headers={"Accept-Language": locale})
    assert response.status_code == 200, response.text
    return {
        output["key"]: output["settings"]["fields"]
        for category in response.json()["data"]["categories"]
        for output in category["outputTypes"]
    }


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_three_output_types_cannot_turn_bypass_off(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str
) -> None:
    """Scenario: 三種是固定的，五種不是."""
    member = await sign_in(client, account_db, "a@example.com")

    fields = await _fields(member, OPTIONS, locale)

    bypass = {key: items[-1] for key, items in fields.items()}
    assert {item["key"] for item in bypass.values()} == {"allow_bypass"}
    assert {key: item["alwaysOn"] for key, item in bypass.items()} == BYPASS_IS_FIXED
    assert all(item["default"] is True for item in bypass.values())
    others = [item for items in fields.values() for item in items[:-1]]
    assert all(("alwaysOn" in item) == (item["kind"] == "boolean") for item in others)
    assert not any(item.get("alwaysOn") for item in others)


async def test_the_settings_options_say_the_same_and_an_annotator_gets_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務設定選項帶同樣的值."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    for locale in ("zh-TW", "en"):
        created = await _fields(leader, OPTIONS, locale)
        for browser in (leader, reviewer):
            assert await _fields(browser, options_path(task_id), locale) == created

    refused = await annotator.request("GET", options_path(task_id))
    assert_status(refused, 403, "PERMISSION_DENIED")
    assert "alwaysOn" not in refused.text
