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


LOCALIZED = ("label", "hint", "addLabel", "placeholder", "message")


def _without_text(value: Any) -> Any:
    """Return ``value`` without the words that follow the language, to compare the rest."""
    if isinstance(value, dict):
        kept = {k: _without_text(v) for k, v in value.items() if k not in LOCALIZED}
        if kept.get("kind") == "text":
            kept.pop("default", None)
        return kept
    if isinstance(value, list):
        return [_without_text(item) for item in value]
    return value


def _settings(data: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {o["key"]: o["settings"] for c in data["categories"] for o in c["outputTypes"]}


def _field(settings: dict[str, Any], key: str) -> dict[str, Any]:
    field: dict[str, Any] = next(f for f in settings["fields"] if f["key"] == key)
    return field


def _without_settings(categories: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {**c, "outputTypes": [{"key": o["key"], "name": o["name"]} for o in c["outputTypes"]]}
        for c in categories
    ]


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
        "settings": _without_text(_settings(data)),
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
    assert _without_settings(data["categories"]) == CATEGORIES_ZH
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
    assert all(set(o) == {"key", "name", "settings"} for o in output_types)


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


PREVIEW_ORDER = {
    "sequence_tagging": 10,
    "entity_recognition": 20,
    "relation_identification": 30,
    "single_label": 40,
    "multi_label": 50,
    "single_dimension": 60,
    "multi_dimension": 70,
    "free_text": 90,
}
BYPASS_ZH = {
    "key": "allow_bypass",
    "kind": "boolean",
    "label": "允許無法判定 (Bypass)",
    "required": False,
    "hint": None,
    "default": True,
}


async def test_every_output_type_carries_its_settings_declaration(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種輸出類型帶著設定宣告."""
    response = await _options(client, account_db, "zh-TW")

    assert response.status_code == 200, response.text
    settings = _settings(response.json()["data"])
    sequence = settings["sequence_tagging"]
    assert {k: v for k, v in sequence.items() if k not in ("fields", "rejectedKeys")} == {
        "preview": "span_tagging",
        "rendersInput": True,
        "rendersEvidence": False,
        "showsPreviewTitle": False,
        "previewOrder": 10,
        "retiredKeys": [],
    }
    assert [f["key"] for f in sequence["fields"]] == ["entities", "snap_unit", "allow_bypass"]
    assert [r["key"] for r in sequence["rejectedKeys"]] == ["allow_overlapping"]
    free_text = settings["free_text"]
    assert (free_text["preview"], free_text["rendersInput"], free_text["rendersEvidence"]) == (
        "free_text",
        True,
        True,
    )
    assert free_text["previewOrder"] == 90
    assert _field(free_text, "input_instruction") == {
        "key": "input_instruction",
        "kind": "text",
        "label": "輸入區說明",
        "required": True,
        "hint": "顯示在輸入內容上方，告訴標記員要閱讀或處理什麼。例：請閱讀以下文章",
        "maxLength": 100,
        "default": "請閱讀以下內容",
    }
    assert {key: s["previewOrder"] for key, s in settings.items()} == PREVIEW_ORDER
    assert all(s["fields"][-1] == BYPASS_ZH for s in settings.values())


async def test_the_settings_declaration_keeps_each_kind_shape(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The declaration of every kind, as api-contract §TaskSettingField shapes it."""
    settings = _settings((await _options(client, account_db, "zh-TW")).json()["data"])

    assert _field(settings["single_dimension"], "dimension") == {
        "key": "dimension",
        "kind": "dimension",
        "label": "維度設定",
        "required": True,
        "hint": None,
        "dimensionKeys": {"name": "dimension_name", "min": "min", "max": "max", "step": "step"},
        "default": {"name": "score", "min": 1, "max": 5, "step": 1},
    }
    assert _field(settings["multi_label"], "label_options") == {
        "key": "label_options",
        "kind": "label_tree",
        "label": "標籤選項",
        "required": True,
        "hint": None,
        "addLabel": "新增根標籤",
        "default": [
            {"id": "emotion", "name": "emotion", "color": None, "children": []},
            {"id": "surprise", "name": "surprise", "color": "#F59E0B", "children": []},
        ],
    }
    snap = _field(settings["entity_recognition"], "snap_unit")
    assert (snap["kind"], snap["default"]) == ("choice", "character")
    assert snap["options"] == [
        {"value": "character", "label": "字元（Character）"},
        {"value": "word", "label": "詞（Word）"},
    ]
    assert _field(settings["entity_recognition"], "allow_overlapping")["default"] is False
    assert _field(settings["relation_identification"], "relation_types")["placeholder"] is None
    assert _field(settings["multi_dimension"], "dimensions")["minItems"] == 1
    max_length = _field(settings["free_text"], "max_length")
    assert (max_length["minimum"], max_length["integer"], max_length["default"]) == (1, True, 512)
    assert settings["sequence_tagging"]["rejectedKeys"] == [
        {
            "key": "allow_overlapping",
            "message": "序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。",
        }
    ]


async def test_the_settings_words_follow_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 設定宣告的字隨語言."""
    member = await sign_in(client, account_db, "a@example.com")
    zh = await member.request("GET", OPTIONS, headers={"Accept-Language": "zh-TW"})
    en = await member.request("GET", OPTIONS, headers={"Accept-Language": "en"})

    settings = _settings(en.json()["data"])
    instruction = _field(settings["free_text"], "input_instruction")
    assert (instruction["label"], instruction["default"]) == (
        "Input section instruction",
        "Read the following content",
    )
    assert _field(settings["free_text"], "output_instruction")["default"] == "Enter your response"
    assert _field(settings["free_text"], "max_length")["label"] == "Max length"
    assert settings["single_label"]["fields"][-1]["label"] == 'Allow "Unable to determine (Bypass)"'
    assert _without_text(settings) == _without_text(_settings(zh.json()["data"]))
