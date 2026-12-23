"""``GET /api/v1/tasks/{taskId}/task-label-preview``: the first record for the label settings'
preview (spec dataset-editing-preview "標記預覽只拿到第一筆的輸入與背景"; api-contract
§getTaskLabelPreview).

Who may read it at all is in ``test_task_dataset_authz.py``.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.task_create import config_for
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import Role, add_creator, sign_in

pytestmark = pytest.mark.integration


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _created(response: httpx.Response) -> uuid.UUID:
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


async def _read(browser: Browser, task_id: uuid.UUID, **options: Any) -> httpx.Response:
    path = f"/api/v1/tasks/{task_id}/task-label-preview"
    response = await browser.request("GET", path, **options)
    assert response.status_code == 200, response.text
    return response


async def test_only_input_and_evidence_columns_are_given(app: FastAPI, leader: Browser) -> None:
    """Scenario: 預覽不取 Output 欄位 (the platform half of 03-03-S114, S115)."""
    hidden = {"draft": "CANARY-DRAFT", "note": "CANARY-NOTE", "label": "CANARY-LABEL"}
    rows = [
        {"channel": f"CHANNEL {n}", **{column: column for column in hidden.values()}, "text": n}
        for n in (1, 2)
    ]
    file = source_file(
        rows,
        public=["channel", hidden["draft"], hidden["note"], "text"],
        answer=[hidden["label"]],
        name="CANARY-FILE.json",
    )
    roles = {"text": "input", hidden["draft"]: "output", "channel": "evidence"}
    task_id = await _created(await send_dataset(leader, [file], fieldRoles=roles))

    with sent_statements(app.state.engine.sync_engine) as sent:
        response = await _read(leader, task_id, params={"page": 2})

    assert response.headers["Cache-Control"] == "private, no-store"
    assert set(response.json()["data"]) == {"record"}
    record = response.json()["data"]["record"]
    assert set(record) == {"inputColumns", "evidenceColumns", "content"}
    assert (record["inputColumns"], record["evidenceColumns"]) == (["text"], ["channel"])
    assert json.loads(record["content"]) == {"channel": "CHANNEL 1", "text": 1}
    assert "CANARY" not in response.text + str(response.headers)
    items = [each for each in sent if "FROM dataset_item" in each]
    assert len(items) == 1 and "LIMIT" in items[0]
    for word in ("source_name", "source_byte_size", "dataset_item_private", "missing_answer"):
        assert not any(word in each for each in sent), word


async def test_the_items_of_a_pair_follow_the_source_file(leader: Browser) -> None:
    """Scenario: 項目對的順序照來源檔."""
    rows = [{"hypothesis": "h", "premise": "p"}] * 2
    task_id = await _created(
        await send_dataset(
            leader,
            [source_file(b"[]"), source_file(rows, public=["hypothesis", "premise"])],
            fieldRoles={"premise": "input", "hypothesis": "input"},
            inputType="item_pair",
            config=config_for("item_pair", ["single_label"]),
        )
    )

    record = (await _read(leader, task_id)).json()["data"]["record"]

    assert record["inputColumns"] == ["hypothesis", "premise"]
    assert record["evidenceColumns"] == []


async def test_a_number_and_a_conversation_keep_their_writing(leader: Browser) -> None:
    content = b'[{"turns" : [{"t": 1.10}], "x":1},{"turns":[{"t":2}],"x":1}]'
    file = source_file(content, public=["turns", "x"])

    task_id = await _created(await send_dataset(leader, [file], fieldRoles={"turns": "input"}))

    record = (await _read(leader, task_id)).json()["data"]["record"]
    assert record["content"] == '{"turns" : [{"t": 1.10}]}'


async def test_a_draft_without_a_dataset(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有資料集的草稿 (this endpoint)."""
    task = await add_task(audit_db, created_by=await add_creator(audit_db))
    leader = await sign_in(audit_client, audit_db, "l@example.com", Role(task.id, "project_leader"))

    assert (await _read(leader, task.id)).json()["data"] == {"record": None}
