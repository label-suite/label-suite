"""``GET /api/v1/task-creation-options`` holds only configuration (spec task-creation
"第一步不送出資料集且建立選項碰不到答案", "建立選項由設定提供並在啟動時驗證";
spec task-label-config "新增一種輸出類型不必改流程"; Hard Rule 5, 6).

An annotator of a task whose data carries a ground-truth label reads the options and gets
no answer, no task name and no task id, and no settings field can show a reference answer.
Serving a stand-in configuration through the service dependency changes the response
without any code change.
"""

import copy
import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_options import TaskCreationOptions
from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.service import TaskCreationService, get_task_creation_service
from tests.factories.tasks import DEFAULT_CONFIG, add_task
from tests.support.output_entries import LABELS_ANSWER
from tests.support.task_authz import assert_no_answer
from tests.support.task_list import Role, add_creator, sign_in

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"
GOLD = "gold-answer-7f3a"
"""The ground truth; distinct from every word the shipped declarations hold."""


def _shipped_settings(*keys: str) -> dict[str, Any]:
    """Return the shipped declarations, keeping only the output types ``keys``."""
    data: dict[str, Any] = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    data["outputTypes"] = [e for e in data["outputTypes"] if e["key"] in keys]
    return data


async def test_an_annotator_reads_the_options_without_any_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 以標記員身分讀建立選項取不到答案; 標記員從建立選項只讀得到平台設定."""
    creator = await add_creator(account_db)
    config = {
        **DEFAULT_CONFIG,
        "fields": {"text": "input", "gold_label": "output"},
        "sample": {"text": "A sentence", "gold_label": GOLD},
    }
    task = await add_task(account_db, created_by=creator, name="Gold task", config=config)
    task.target_agreement_overrides = {"entity_recognition": 0.4321}
    await account_db.commit()
    annotator = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))

    response = await annotator.request("GET", OPTIONS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body["data"]) == {"categories", "inputTypes", "autoInputGuess", "limits"}
    assert_no_answer(body, task.id)
    serialized = json.dumps(body, ensure_ascii=False)
    for word in ("gold_label", GOLD, "A sentence", "Gold task", "0.4321"):
        assert word not in serialized
    for word in ("targetThreshold", "effectiveThreshold"):
        assert word not in serialized
    metrics = {
        o["key"]: o["agreementMetric"] for c in body["data"]["categories"] for o in c["outputTypes"]
    }
    assert metrics["entity_recognition"]["defaultThreshold"] == 0.8
    fields = [
        field
        for category in body["data"]["categories"]
        for output_type in category["outputTypes"]
        for field in output_type["settings"]["fields"]
    ]
    assert fields
    assert not {f["key"] for f in fields} & {"show_reference", "show_reference_to_annotator"}
    templates = [
        output_type["settings"]["template"]
        for category in body["data"]["categories"]
        for output_type in category["outputTypes"]
    ]
    assert any(templates)
    for template in filter(None, templates):
        assert not set(template) & {"show_reference", "show_reference_to_annotator"}


@pytest.fixture
def stand_in(app: FastAPI) -> Iterator[None]:
    catalog = OutputTypeCatalog.from_entries(
        [
            {
                "key": "single_label",
                "group": "single",
                "name": {"zh-TW": "單標", "en": "One"},
                "iaa_metric": None,
                **LABELS_ANSWER,
            }
        ]
    )
    options = TaskCreationOptions.from_data(
        {
            "categories": [
                {
                    "key": "classification",
                    "name": {"zh-TW": "分類", "en": "Classification"},
                    "selection": "single",
                    "dryRunSampleRatio": 0.2,
                    "outputTypes": ["single_label"],
                }
            ],
            "inputTypes": [
                {"key": "single_item", "name": {"zh-TW": "單", "en": "One"}, "inputFieldCount": 1}
            ],
            "autoInputGuess": {"cues": ["text"], "limitWithoutInputType": 1},
        },
        catalog,
    )
    settings = OutputSettingsCatalog.from_data(_shipped_settings("single_label"), catalog)
    service = TaskCreationService(options=options, catalog=catalog, settings=settings)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides[get_task_creation_service] = lambda: service
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides.pop(get_task_creation_service, None)


@pytest.mark.usefixtures("stand_in")
async def test_the_options_follow_the_configuration_without_code_changes(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 名單隨設定改變而不改程式."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request("GET", OPTIONS, headers={"Accept-Language": "en"})

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    output_types = data["categories"][0]["outputTypes"]
    categories = [{**c, "outputTypes": None} for c in data["categories"]]
    assert categories == [
        {
            "key": "classification",
            "name": "Classification",
            "selection": "single",
            "dryRunSampleRatio": 0.2,
            "outputTypes": None,
        }
    ]
    assert [{k: v for k, v in o.items() if k != "settings"} for o in output_types] == [
        {"key": "single_label", "name": "One", "agreementMetric": None}
    ]
    settings = output_types[0]["settings"]
    assert settings["preview"] == "single_choice"
    assert settings["previewOrder"] == 40
    assert [(f["key"], f["kind"]) for f in settings["fields"]] == [
        ("label_options", "label_list"),
        ("allow_bypass", "boolean"),
    ]
    assert data["inputTypes"] == [
        {"key": "single_item", "name": "One", "inputFieldCount": 1, "itemNameFallbacks": None}
    ]
    assert data["autoInputGuess"] == {"cues": ["text"], "limitWithoutInputType": 1}


@pytest.mark.usefixtures("stand_in")
async def test_the_dry_run_sample_ratio_follows_the_configuration(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 試標比例隨設定改變而不改程式 (backend half)."""
    member = await sign_in(client, account_db, "a@example.com")

    for locale in ("zh-TW", "en"):
        response = await member.request("GET", OPTIONS, headers={"Accept-Language": locale})

        assert response.status_code == 200, response.text
        categories = response.json()["data"]["categories"]
        assert [(c["key"], c["dryRunSampleRatio"]) for c in categories] == [("classification", 0.2)]


SENTIMENT_TEMPLATE = {
    "dimension_name": "sentiment",
    "min": -2,
    "max": 2,
    "step": 1,
    "allow_bypass": True,
}
"""The stand-in ``sentiment_score``'s own template."""


def _service_with(added_key: str, metric: dict[str, Any] | None) -> TaskCreationService:
    """Return a service that offers ``added_key`` as well, like single dimension."""
    keys = ("single_dimension", added_key)
    catalog = OutputTypeCatalog.from_entries(
        {
            "key": key,
            "group": "scoring",
            "name": {"zh-TW": key, "en": key},
            "iaa_metric": metric if key == added_key else None,
            **LABELS_ANSWER,
        }
        for key in keys
    )
    options = TaskCreationOptions.from_data(
        {
            "categories": [
                {
                    "key": "regression",
                    "name": {"zh-TW": "回歸", "en": "Regression"},
                    "selection": "single",
                    "dryRunSampleRatio": 0.15,
                    "outputTypes": list(keys),
                }
            ],
            "inputTypes": [
                {"key": "single_item", "name": {"zh-TW": "單", "en": "One"}, "inputFieldCount": 1}
            ],
            "autoInputGuess": {"cues": ["text"], "limitWithoutInputType": 1},
        },
        catalog,
    )
    data = _shipped_settings("single_dimension")
    added = copy.deepcopy(data["outputTypes"][0])
    data["outputTypes"].append(
        {**added, "key": added_key, "previewOrder": 65, "template": SENTIMENT_TEMPLATE}
    )
    settings = OutputSettingsCatalog.from_data(data, catalog)
    return TaskCreationService(options=options, catalog=catalog, settings=settings)


@pytest.fixture
def sentiment_score(app: FastAPI) -> Iterator[None]:
    """A catalog, categories and declarations with ``sentiment_score``, like single dimension."""
    service = _service_with("sentiment_score", None)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides[get_task_creation_service] = lambda: service
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides.pop(get_task_creation_service, None)


@pytest.mark.usefixtures("sentiment_score")
async def test_a_new_output_type_needs_no_code_change(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-02-S143] (backend half) Scenario: 新增一種輸出類型不必改流程."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request("GET", OPTIONS, headers={"Accept-Language": "en"})

    assert response.status_code == 200, response.text
    output_types = response.json()["data"]["categories"][0]["outputTypes"]
    assert [o["key"] for o in output_types] == ["single_dimension", "sentiment_score"]
    single, added = (o["settings"] for o in output_types)
    assert added["preview"] == single["preview"] == "slider"
    assert added["previewOrder"] == 65
    assert [(f["key"], f["kind"]) for f in added["fields"]] == [
        ("dimension", "dimension"),
        ("allow_bypass", "boolean"),
    ]
    assert added["fields"] == single["fields"]


@pytest.mark.usefixtures("sentiment_score")
async def test_templates_are_keyed_by_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 範本以輸出類型為鍵."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request("GET", OPTIONS, headers={"Accept-Language": "zh-TW"})

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    settings = {o["key"]: o["settings"] for c in data["categories"] for o in c["outputTypes"]}
    assert settings["sentiment_score"]["template"] == SENTIMENT_TEMPLATE
    assert settings["single_dimension"]["template"] is None
    assert set(data) == {"categories", "inputTypes", "autoInputGuess", "limits"}


@pytest.fixture
def probe_output(app: FastAPI) -> Iterator[None]:
    """A configuration that offers ``probe_output`` with a metric of its own."""
    names = {"zh-TW": "測試指標", "en": "Test metric"}
    service = _service_with("probe_output", {"name": names, "default_threshold": 0.6})
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides[get_task_creation_service] = lambda: service
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 options are config, swapped on purpose
    app.dependency_overrides.pop(get_task_creation_service, None)


@pytest.mark.usefixtures("probe_output")
async def test_a_new_output_type_brings_its_own_metric(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 名單多一種輸出類型."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request("GET", OPTIONS, headers={"Accept-Language": "zh-TW"})

    assert response.status_code == 200, response.text
    output_types = response.json()["data"]["categories"][0]["outputTypes"]
    assert {o["key"]: o["agreementMetric"] for o in output_types} == {
        "single_dimension": None,
        "probe_output": {"name": "測試指標", "defaultThreshold": 0.6},
    }
