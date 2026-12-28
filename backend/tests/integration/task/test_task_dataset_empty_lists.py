"""``GET /api/v1/tasks/{taskId}/task-dataset``: how many values of a column are an empty list
(spec dataset-editing-preview "每一欄另外說出空清單的筆數"; api-contract §空清單的筆數).

They stay counted as missing, because the platform does not know what the column will be used
for. Only a public column is told of. Every dataset is made through ``createTask``.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import SourceFile, source_file
from tests.support.browser import Browser
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _read(leader: Browser, files: Sequence[SourceFile]) -> httpx.Response:
    created = await send_dataset(leader, files)
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    response = await leader.request("GET", f"/api/v1/tasks/{task_id}/task-dataset")
    assert response.status_code == 200, response.text
    return response


def _column(response: httpx.Response, name: str) -> dict[str, Any]:
    columns = response.json()["data"]["dataset"]["columns"]
    [column] = [column for column in columns if column["name"] == name]
    return dict(column)


async def test_the_empty_lists_are_counted_besides(leader: Browser) -> None:
    """Scenario: 空清單另外算一次."""
    rows: list[dict[str, Any]] = [{"text": "t", "spans": [[0, 1, "a"]]} for _ in range(100)]
    rows[4]["spans"] = []
    rows[9]["spans"] = None
    rows[19]["spans"] = []
    del rows[29]["spans"]
    rows[99]["spans"] = []

    response = await _read(leader, [source_file(rows, public=["text", "spans"])])

    assert _column(response, "spans") == {
        "name": "spans",
        "types": ["array"],
        "presentCount": 95,
        "missingCount": 5,
        "emptyListCount": 3,
        "missingRecords": [
            {"sourceOrdinal": 1, "rowNo": 5, "recordId": None, "isEmptyList": True},
            {"sourceOrdinal": 1, "rowNo": 10, "recordId": None, "isEmptyList": False},
            {"sourceOrdinal": 1, "rowNo": 20, "recordId": None, "isEmptyList": True},
        ],
    }
    assert _column(response, "text")["emptyListCount"] == 0


async def test_each_missing_record_says_which_file_its_empty_list_is_in(leader: Browser) -> None:
    """Scenario: 移除一個檔案後重新算 (what the page needs for it)."""
    first = [{"text": "t", "spans": []}, {"text": "t", "spans": [[0, 1, "a"]]}]
    second = [{"text": "t", "spans": None}, {"text": "t", "spans": [[0, 1, "a"]]}]

    response = await _read(
        leader, [source_file(rows, public=["text", "spans"]) for rows in (first, second)]
    )

    spans = _column(response, "spans")
    assert (spans["missingCount"], spans["emptyListCount"]) == (2, 1)
    assert [(r["sourceOrdinal"], r["isEmptyList"]) for r in spans["missingRecords"]] == [
        (1, True),
        (2, False),
    ]


async def test_nothing_is_said_of_the_empty_lists_of_a_protected_column(leader: Browser) -> None:
    """Scenario: 受保護的欄位不在回應裡 (their empty lists neither)."""
    rows = [{"text": "t", "CANARY-gold": [], "CANARY-note": []} for _ in range(2)]
    first = source_file(rows, public=["text", "CANARY-note"], answer=["CANARY-gold"])
    second = source_file(rows, public=["text"], answer=["CANARY-gold"], other=["CANARY-note"])

    response = await _read(leader, [first, second])

    assert "CANARY" not in response.text
    columns = response.json()["data"]["dataset"]["columns"]
    assert [(column["name"], column["emptyListCount"]) for column in columns] == [("text", 0)]
