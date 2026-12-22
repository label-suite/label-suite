"""The reason a task went back to draft and what is left reach nobody else (spec task-lifecycle
"退回原因與剩餘數不外露"; Hard Rule 6; security-agent-rules S9).

A reason may quote an answer. It is stored on the cycle and only the overview gives it out, to
project leaders and reviewers.
"""

import json
import logging
import uuid
from collections.abc import Callable, Iterator
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import TaskRunItem
from tests.support.annotation_work import add_record
from tests.support.browser import Browser
from tests.support.closing import add_running_task
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.lifecycle import closure, cycle_state, send_closure
from tests.support.publications import end_round, overview_path, published, status_records
from tests.support.task_list import Role, set_task_cell, sign_in

pytestmark = pytest.mark.integration

REASON = "CANARY-reason"
ANSWER = "CANARY-answer"
SHARED_READS = (
    "/api/v1/tasks",
    "/api/v1/task-list-access",
    "/api/v1/task-role-summary",
    "/api/v1/dashboard-entry-access",
)


def _fields(body: Any, prefix: str = "") -> Iterator[str]:
    """Yield the path of every field of a JSON body; list items share one path."""
    if isinstance(body, dict):
        for name, child in body.items():
            yield f"{prefix}.{name}"
            yield from _fields(child, f"{prefix}.{name}")
    elif isinstance(body, list):
        for child in body:
            yield from _fields(child, f"{prefix}[]")


async def _shared(annotator: Browser) -> dict[str, tuple[int, set[str]]]:
    """Read what every annotator can; return each status and field set."""
    seen: dict[str, tuple[int, set[str]]] = {}
    for path in SHARED_READS:
        response = await annotator.request("GET", path)
        assert "CANARY" not in response.text, path
        seen[path] = (response.status_code, set(_fields(response.json())))
    return seen


async def test_an_annotator_finds_neither_the_reason_nor_what_is_left(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    serve_source: Callable[[DatasetItemSource], None],
) -> None:
    """Scenario: 標記員讀得到的地方沒有退回原因."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    task = await add_running_task(audit_client, audit_db, held=1)
    await end_round(audit_db, task.id)
    annotator = await sign_in(audit_client, audit_db, "n@example.com", Role(task.id, "annotator"))
    before = await _shared(annotator)

    closed = await send_closure(task.ready.leader, task.id, closure(reason=REASON))
    assert closed.status_code == 201, closed.text
    await published(task.ready)

    assert (await cycle_state(audit_db, task.id)).cycles[0] == ("rejected", REASON)
    after = await _shared(annotator)
    assert after == before
    assert {status for status, _ in after.values()} == {200}
    await set_task_cell(matrix_db, "annotator", "task.detail.view", True)
    for path in (
        f"/api/v1/tasks/{task.id}",
        overview_path(task.id),
        f"/api/v1/tasks/{task.id}/task-settings-detail",
    ):
        refused = await annotator.request("GET", path)
        assert refused.status_code == 403, path
        assert refused.json()["data"] is None
        for word in ("CANARY", "progress", "actual", "iaa", "agreement", "rejection"):
            assert word not in refused.text, path


async def test_no_answer_record_or_log_repeats_the_reason(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 紀錄與日誌沒有退回原因."""
    caplog.set_level(logging.DEBUG)
    task = await add_running_task(audit_client, audit_db, held=1)
    holder = task.ready.annotators[0]
    await add_record(audit_db, task.work, task.slots[0], holder, status="submitted", answer=ANSWER)
    await end_round(audit_db, task.id)
    items: list[uuid.UUID] = list(await audit_db.scalars(select(TaskRunItem.dataset_item_id)))
    # What the tests themselves write is logged as well; only the requests count.
    caplog.clear()

    responses = [
        await send_closure(task.ready.leader, task.id, closure(reason=reason))
        for reason in (REASON + "多" * 500, REASON, REASON)
    ]

    assert [response.status_code for response in responses] == [400, 201, 409]
    records = await status_records(audit_db, task.id)
    assert len(records) == 1
    said = [
        *(response.text + json.dumps(dict(response.headers)) for response in responses),
        *(json.dumps(r.payload_summary) + str(r.pii_values) for r in records),
        *(f"{line.getMessage()} {line.__dict__}" for line in caplog.records),
    ]
    assert items != []
    hidden = {REASON, ANSWER, *(str(item) for item in items), *(item.hex for item in items)}
    for text in said:
        assert [secret for secret in hidden if secret in text] == []
    assert (await cycle_state(audit_db, task.id)).cycles == (("rejected", REASON),)
