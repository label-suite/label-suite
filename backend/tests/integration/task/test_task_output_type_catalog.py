"""``GET /api/v1/task-output-type-catalog`` (spec task-list "輸出類型名單由後端設定提供";
api-contract §getTaskOutputTypeCatalog; Hard Rule 5).

The list, its order, the names in the request's language and the tag groups come from the
backend's catalog file only; serving a stand-in catalog through the dependency override
changes the response and the ``outputType`` validation without any code change.
"""

from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from tests.factories.tasks import add_task
from tests.support.output_entries import LABELS_ANSWER
from tests.support.profile import assert_error, set_cell
from tests.support.task_list import CATALOG, Role, add_creator, list_tasks, sign_in

pytestmark = pytest.mark.integration

KEYS = [
    "single_label",
    "multi_label",
    "single_dimension",
    "multi_dimension",
    "sequence_tagging",
    "entity_recognition",
    "relation_identification",
    "free_text",
]


async def _catalog(client: httpx.AsyncClient, db: AsyncSession, locale: str) -> httpx.Response:
    member = await sign_in(client, db, "a@example.com")
    return await member.request("GET", CATALOG, headers={"Accept-Language": locale})


async def test_the_chinese_catalog(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 中文名單."""
    response = await _catalog(client, account_db, "zh-TW")

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert "Accept-Language" in response.headers["vary"]
    entries = response.json()["data"]["outputTypes"]
    assert set(response.json()["data"]) == {"outputTypes"}
    assert [entry["key"] for entry in entries] == KEYS
    assert [entry["name"] for entry in entries] == [
        "單一標籤",
        "多標籤",
        "單維度",
        "多維度",
        "序列標註",
        "實體辨識",
        "關係識別",
        "自由文字",
    ]
    assert all(set(entry) == {"key", "name", "group"} for entry in entries)


async def test_the_english_catalog(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 英文名單."""
    response = await _catalog(client, account_db, "en")

    assert [entry["name"] for entry in response.json()["data"]["outputTypes"]] == [
        "Single Label",
        "Multi-Label",
        "Single Dimension",
        "Multi-Dimension",
        "Sequence Tagging",
        "Entity Recognition",
        "Relation Identification",
        "Free Text",
    ]


@pytest.fixture
def stand_in(app: FastAPI) -> Iterator[None]:
    catalog = OutputTypeCatalog.from_entries(
        {
            "key": key,
            "group": "single",
            "name": {"zh-TW": key, "en": key.title()},
            "iaa_metric": None,
            **LABELS_ANSWER,
        }
        for key in ("free_text", "alpha", "beta")
    )
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped on purpose
    app.dependency_overrides[get_output_type_catalog] = lambda: catalog
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped on purpose
    app.dependency_overrides.pop(get_output_type_catalog, None)


@pytest.mark.usefixtures("stand_in")
async def test_the_catalog_follows_the_configuration_without_code_changes(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 名單隨設定改變而不改程式."""
    creator = await add_creator(account_db)
    alpha = await add_task(account_db, created_by=creator, outputs=["alpha"])
    member = await sign_in(client, account_db, "b@example.com", Role(alpha.id, "reviewer"))

    response = await member.request("GET", CATALOG, headers={"Accept-Language": "en"})

    assert response.json()["data"]["outputTypes"] == [
        {"key": "free_text", "name": "Free_Text", "group": "single"},
        {"key": "alpha", "name": "Alpha", "group": "single"},
        {"key": "beta", "name": "Beta", "group": "single"},
    ]
    assert_error(await list_tasks(member, outputType="single_label"), 422, "VALIDATION_FAILED")
    found = await list_tasks(member, outputType="alpha")
    assert [row["id"] for row in found.json()["data"]["items"]] == [str(alpha.id)]


async def test_the_catalog_holds_no_task_data(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator, name="Private task name")
    member = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))

    response = await member.request("GET", CATALOG)

    assert "Private task name" not in response.text
    assert str(task.id) not in response.text


async def test_the_catalog_is_refused_when_the_list_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (``getTaskOutputTypeCatalog``)."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", "task.list.view", False)

    assert_error(await member.request("GET", CATALOG), 403, "PERMISSION_DENIED")
