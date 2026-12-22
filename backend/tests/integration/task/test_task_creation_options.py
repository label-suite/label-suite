"""``GET /api/v1/task-creation-options``: content, language and headers (spec task-creation
"建立選項的內容、語言與標頭", "建立選項端點的其他錯誤"; api-contract §getTaskCreationOptions).

Real login and real matrix. The names follow ``Accept-Language``; every key, the order,
the selections, the dry-run sample ratios, the input-field counts, the cues, the nine
limits, the tree limits, the prefill shapes and the entity sources do not. The outer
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
        "dryRunSampleRatio": 0.12,
        "outputTypes": [
            {"key": "single_label", "name": "單一標籤"},
            {"key": "multi_label", "name": "多標籤"},
        ],
    },
    {
        "key": "regression",
        "name": "回歸",
        "selection": "single",
        "dryRunSampleRatio": 0.15,
        "outputTypes": [
            {"key": "single_dimension", "name": "單維度"},
            {"key": "multi_dimension", "name": "多維度"},
        ],
    },
    {
        "key": "sequence",
        "name": "序列",
        "selection": "multiple",
        "dryRunSampleRatio": 0.15,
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
        "dryRunSampleRatio": 0.18,
        "outputTypes": [{"key": "free_text", "name": "自由文字"}],
    },
]
AUTO_INPUT_GUESS = {
    "cues": ["text", "content", "sentence", "passage", "document", "body", "context"],
    "limitWithoutInputType": 1,
}
LIMITS = {
    "taskNameMaxLength": 100,
    "datasetFileMaxBytes": 209715200,
    "datasetMinRecords": 2,
    "configFileMaxBytes": 1048576,
    "itemNameMaxLength": 100,
    "prefillDistinctValuesMax": 500,
    "guidelineTextMaxLength": 10000,
    "guidelineAttachmentsMaxCount": 10,
    "guidelineAttachmentMaxBytes": 20971520,
}


async def _options(
    client: httpx.AsyncClient, db: AsyncSession, locale: str, **params: str
) -> httpx.Response:
    member = await sign_in(client, db, "a@example.com")
    return await member.request("GET", OPTIONS, params=params, headers={"Accept-Language": locale})


LOCALIZED = ("label", "hint", "addLabel", "placeholder", "message")


def _without_text(value: Any) -> Any:
    """Return ``value`` without the words that follow the language, to compare the rest.

    A template's ``text`` values follow the language too; they are the fragment keys of
    the declaration's ``text`` fields.
    """
    if isinstance(value, dict):
        kept = {k: _without_text(v) for k, v in value.items() if k not in LOCALIZED}
        if kept.get("kind") == "text":
            kept.pop("default", None)
        if isinstance(value.get("template"), dict):
            texts = {f["key"] for f in value["fields"] if f["kind"] == "text"}
            kept["template"] = {k: v for k, v in value["template"].items() if k not in texts}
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
                "dryRunSampleRatio": c["dryRunSampleRatio"],
                "outputTypes": [o["key"] for o in c["outputTypes"]],
            }
            for c in data["categories"]
        ],
        "inputTypes": [
            {
                "key": i["key"],
                "inputFieldCount": i["inputFieldCount"],
                "itemNameFallbacks": i["itemNameFallbacks"] is not None,
            }
            for i in data["inputTypes"]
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
        {"key": "single_item", "name": "單一項目", "inputFieldCount": 1, "itemNameFallbacks": None},
        {
            "key": "item_pair",
            "name": "項目對",
            "inputFieldCount": 2,
            "itemNameFallbacks": ["句子 A", "句子 B"],
        },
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
    assert data["inputTypes"][1]["itemNameFallbacks"] == ["Sentence A", "Sentence B"]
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
    assert all(set(o) == {"key", "name", "settings", "agreementMetric"} for o in output_types)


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
    advanced = ("fields", "rejectedKeys", "template", "prefill", "entitySource")
    assert {k: v for k, v in sequence.items() if k not in advanced} == {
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
        "maxDepth": 8,
        "maxNodes": 500,
        "maxTextLength": 100,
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
    template = settings["free_text"]["template"]
    assert (template["input_instruction"], template["output_instruction"]) == (
        "Read the following content",
        "Enter your response",
    )
    zh_template = _settings(zh.json()["data"])["free_text"]["template"]
    assert zh_template["input_instruction"] == "請閱讀以下內容"
    assert en.json()["data"]["inputTypes"][1]["itemNameFallbacks"] == ["Sentence A", "Sentence B"]
    assert zh.json()["data"]["inputTypes"][1]["itemNameFallbacks"] == ["句子 A", "句子 B"]
    assert _without_text(settings) == _without_text(_settings(zh.json()["data"]))


PREFILL = {
    "sequence_tagging": {"shapes": ["spans"], "seeds": None, "selectionLimit": None},
    "entity_recognition": {"shapes": ["spans"], "seeds": None, "selectionLimit": None},
    "relation_identification": {
        "shapes": ["triples"],
        "seeds": "relation_types",
        "selectionLimit": None,
    },
    "single_label": {"shapes": ["label"], "seeds": "label_options", "selectionLimit": None},
    "multi_label": {
        "shapes": ["label_list", "label_paths"],
        "seeds": "label_options",
        "selectionLimit": "max_selections",
    },
    "single_dimension": {"shapes": ["number"], "seeds": None, "selectionLimit": None},
    "multi_dimension": {"shapes": ["number_map"], "seeds": "dimensions", "selectionLimit": None},
    "free_text": {"shapes": ["text"], "seeds": None, "selectionLimit": None},
}


async def test_the_options_carry_the_step_two_advanced_declarations(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 建立選項帶第二步的進階宣告."""
    response = await _options(client, account_db, "zh-TW")

    assert response.status_code == 200, response.text
    settings = _settings(response.json()["data"])
    for value in settings.values():
        assert {"template", "prefill", "entitySource"} <= set(value)
        assert value["template"] is None or isinstance(value["template"], dict)
    tree = _field(settings["multi_label"], "label_options")
    assert (tree["maxDepth"], tree["maxNodes"], tree["maxTextLength"]) == (8, 500, 100)
    assert {key: value["prefill"] for key, value in settings.items()} == PREFILL
    sources = {key: value["entitySource"] for key, value in settings.items()}
    assert sources.pop("relation_identification") == {
        "key": "source_output",
        "outputType": "entity_recognition",
    }
    assert set(map(str, sources.values())) == {"None"}
    others = [
        f for value in settings.values() for f in value["fields"] if f["kind"] != "label_tree"
    ]
    assert not any("maxDepth" in field for field in others)


METRICS_ZH: dict[str, dict[str, Any] | None] = {
    "single_label": {"name": "Krippendorff's Alpha（nominal）", "defaultThreshold": 0.8},
    "multi_label": {"name": "Krippendorff's Alpha（nominal）", "defaultThreshold": 0.8},
    "single_dimension": {
        "name": "ICC（2,1）（Intraclass Correlation Coefficient）",
        "defaultThreshold": 0.75,
    },
    "multi_dimension": {
        "name": "ICC（Intraclass Correlation Coefficient）",
        "defaultThreshold": 0.8,
    },
    "sequence_tagging": {"name": "Krippendorff 單位化 u-α", "defaultThreshold": None},
    "entity_recognition": {"name": "Pairwise Entity-level F1（strict）", "defaultThreshold": 0.8},
    "relation_identification": {"name": "Pairwise Triple-level F1", "defaultThreshold": 0.75},
    "free_text": None,
}
METRIC_NAMES_EN = {
    "single_label": "Krippendorff's Alpha (nominal)",
    "multi_label": "Krippendorff's Alpha (nominal)",
    "single_dimension": "ICC(2,1) (Intraclass Correlation Coefficient)",
    "multi_dimension": "ICC (Intraclass Correlation Coefficient)",
    "sequence_tagging": "Krippendorff's Unitizing u-α",
    "entity_recognition": "Pairwise Entity-level F1 (strict)",
    "relation_identification": "Pairwise Triple-level F1",
}


async def _metrics(
    client: httpx.AsyncClient, db: AsyncSession, locale: str
) -> dict[str, dict[str, Any] | None]:
    data = (await _options(client, db, locale)).json()["data"]
    return {o["key"]: o["agreementMetric"] for c in data["categories"] for o in c["outputTypes"]}


async def test_the_metric_and_default_threshold_of_every_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 八種輸出類型的指標與預設門檻; 還沒有門檻與沒有自動指標是兩種狀態."""
    assert await _metrics(client, account_db, "zh-TW") == METRICS_ZH


async def test_the_metric_names_follow_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 指標名稱隨語言; the thresholds do not follow it."""
    expected = {
        key: None if metric is None else {**metric, "name": METRIC_NAMES_EN[key]}
        for key, metric in METRICS_ZH.items()
    }

    assert await _metrics(client, account_db, "en") == expected
