"""``GET /api/v1/task-creation-options`` holds only configuration (spec task-creation
"第一步不送出資料集且建立選項碰不到答案", "建立選項由設定提供並在啟動時驗證"; Hard Rule 5, 6).

An annotator of a task whose data carries a ground-truth label reads the options and gets
no answer, no task name and no task id. Serving a stand-in configuration through the
service dependency changes the response without any code change.
"""

import json
from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_options import TaskCreationOptions
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.service import TaskCreationService, get_task_creation_service
from tests.factories.tasks import DEFAULT_CONFIG, add_task
from tests.support.task_authz import assert_no_answer
from tests.support.task_list import Role, add_creator, sign_in

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"


async def test_an_annotator_reads_the_options_without_any_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 以標記員身分讀建立選項取不到答案."""
    creator = await add_creator(account_db)
    config = {
        **DEFAULT_CONFIG,
        "fields": {"text": "input", "gold_label": "output"},
        "sample": {"text": "A sentence", "gold_label": "positive"},
    }
    task = await add_task(account_db, created_by=creator, name="Gold task", config=config)
    annotator = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))

    response = await annotator.request("GET", OPTIONS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body["data"]) == {"categories", "inputTypes", "autoInputGuess", "limits"}
    assert_no_answer(body, task.id)
    serialized = json.dumps(body, ensure_ascii=False)
    for word in ("gold_label", "positive", "A sentence", "Gold task"):
        assert word not in serialized


@pytest.fixture
def stand_in(app: FastAPI) -> Iterator[None]:
    catalog = OutputTypeCatalog.from_entries(
        [{"key": "single_label", "group": "single", "name": {"zh-TW": "單標", "en": "One"}}]
    )
    options = TaskCreationOptions.from_data(
        {
            "categories": [
                {
                    "key": "classification",
                    "name": {"zh-TW": "分類", "en": "Classification"},
                    "selection": "single",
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
    service = TaskCreationService(options=options, catalog=catalog)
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
    assert data["categories"] == [
        {
            "key": "classification",
            "name": "Classification",
            "selection": "single",
            "outputTypes": [{"key": "single_label", "name": "One"}],
        }
    ]
    assert data["inputTypes"] == [{"key": "single_item", "name": "One", "inputFieldCount": 1}]
    assert data["autoInputGuess"] == {"cues": ["text"], "limitWithoutInputType": 1}
