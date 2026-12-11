"""``GET /api/v1/task-creation-options``: content, language and headers (spec task-creation
"建立選項的內容、語言與標頭", "建立選項端點的其他錯誤"; api-contract §getTaskCreationOptions).

Real login and real matrix. The names follow ``Accept-Language``; every key, the order,
the selections, the input-field counts, the cues and the three limits do not. The outer
``message`` stays ``Success`` in English (A8).
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"

CATEGORIES_ZH = [
    {
        "key": "classification",
        "name": "分類",
        "selection": "single",
        "outputTypes": [
            {"key": "single_label", "name": "單一標籤"},
            {"key": "multi_label", "name": "多標籤"},
        ],
    },
    {
        "key": "regression",
        "name": "回歸",
        "selection": "single",
        "outputTypes": [
            {"key": "single_dimension", "name": "單維度"},
            {"key": "multi_dimension", "name": "多維度"},
        ],
    },
    {
        "key": "sequence",
        "name": "序列",
        "selection": "multiple",
        "outputTypes": [
            {"key": "sequence_tagging", "name": "序列標註"},
            {"key": "entity_recognition", "name": "實體辨識"},
            {"key": "relation_identification", "name": "關係識別"},
        ],
    },
    {
        "key": "generation",
        "name": "生成",
        "selection": "multiple",
        "outputTypes": [{"key": "free_text", "name": "自由文字"}],
    },
]
AUTO_INPUT_GUESS = {
    "cues": ["text", "content", "sentence", "passage", "document", "body", "context"],
    "limitWithoutInputType": 1,
}
LIMITS = {"taskNameMaxLength": 100, "datasetFileMaxBytes": 209715200, "datasetMinRecords": 2}


async def _options(
    client: httpx.AsyncClient, db: AsyncSession, locale: str, **params: str
) -> httpx.Response:
    member = await sign_in(client, db, "a@example.com")
    return await member.request("GET", OPTIONS, params=params, headers={"Accept-Language": locale})


def _without_names(data: dict[str, Any]) -> dict[str, Any]:
    """Return ``data`` with every ``name`` removed, to compare what must not change."""
    return {
        "categories": [
            {
                "key": c["key"],
                "selection": c["selection"],
                "outputTypes": [o["key"] for o in c["outputTypes"]],
            }
            for c in data["categories"]
        ],
        "inputTypes": [
            {"key": i["key"], "inputFieldCount": i["inputFieldCount"]} for i in data["inputTypes"]
        ],
        "autoInputGuess": data["autoInputGuess"],
        "limits": data["limits"],
    }


async def test_the_chinese_creation_options(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 中文的建立選項."""
    response = await _options(client, account_db, "zh-TW")

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert "Accept-Language" in response.headers["vary"]
    body = response.json()
    assert (body["success"], body["code"], body["message"]) == (True, "OK", "Success")
    data = body["data"]
    assert set(data) == {"categories", "inputTypes", "autoInputGuess", "limits"}
    assert data["categories"] == CATEGORIES_ZH
    assert data["inputTypes"] == [
        {"key": "single_item", "name": "單一項目", "inputFieldCount": 1},
        {"key": "item_pair", "name": "項目對", "inputFieldCount": 2},
    ]
    assert data["autoInputGuess"] == AUTO_INPUT_GUESS
    assert data["limits"] == LIMITS


async def test_the_english_creation_options(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 英文的建立選項."""
    member = await sign_in(client, account_db, "a@example.com")
    zh = await member.request("GET", OPTIONS, headers={"Accept-Language": "zh-TW"})
    en = await member.request("GET", OPTIONS, headers={"Accept-Language": "en"})

    assert en.status_code == 200, en.text
    assert en.json()["message"] == "Success"
    assert en.headers["content-language"] == "en"
    data = en.json()["data"]
    assert [c["name"] for c in data["categories"]] == [
        "Classification",
        "Regression",
        "Sequence",
        "Generation",
    ]
    assert [i["name"] for i in data["inputTypes"]] == ["Single item", "Item pair"]
    names = {o["key"]: o["name"] for c in data["categories"] for o in c["outputTypes"]}
    assert names["entity_recognition"] == "Entity Recognition"
    assert names["free_text"] == "Free Text"
    assert _without_names(data) == _without_names(zh.json()["data"])


async def test_the_creation_options_carry_no_list_group(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 建立選項不帶任務列表的分組."""
    response = await _options(client, account_db, "en")

    output_types = [o for c in response.json()["data"]["categories"] for o in c["outputTypes"]]
    assert output_types
    assert all(set(o) == {"key", "name"} for o in output_types)


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_no_retired_output_type_appears(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str
) -> None:
    """[03-02-S57] (API half) Scenario: 退役的輸出類型不出現."""
    response = await _options(client, account_db, locale)

    keys = [o["key"] for c in response.json()["data"]["categories"] for o in c["outputTypes"]]
    assert sorted(keys) == sorted(
        [
            "single_label",
            "multi_label",
            "single_dimension",
            "multi_dimension",
            "sequence_tagging",
            "entity_recognition",
            "relation_identification",
            "free_text",
        ]
    )


async def test_undeclared_parameters_are_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 未宣告的參數被忽略."""
    member = await sign_in(client, account_db, "a@example.com")
    plain = await member.request("GET", OPTIONS)
    extra = await member.request("GET", OPTIONS, params={"role": "admin", "categories": "x"})

    assert extra.status_code == 200, extra.text
    assert extra.json()["data"] == plain.json()["data"]
