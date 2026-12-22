"""``POST /api/v1/tasks`` reaches no answer (spec task-creation "建立的請求與回應碰不到答案";
Hard Rule 6; api-contract §欄位遮蔽).

An annotator of another task whose reviewer guideline holds a canary creates a task of
their own: the response is only the new task ID, with no guideline text, file name or
other task ID. A ``409`` and a ``400`` carry no task ID, guideline text or file name
either.
"""

import uuid

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskGuidelineVersion
from tests.factories.tasks import add_task
from tests.support.task_authz import assert_no_answer
from tests.support.task_create import FilePart, payload, send_create
from tests.support.task_list import Role, add_creator, sign_in

pytestmark = pytest.mark.integration

CANARY = "REVIEW-CANARY-8812"
GUIDE = "ANNOTATOR-GUIDE-7714"
FILE_NAME = "gold-answers-5521.pdf"


async def _reviewed_task(db: AsyncSession) -> Task:
    creator = await add_creator(db)
    task = await add_task(db, created_by=creator, name="Reviewed task")
    await db.execute(
        update(TaskGuidelineVersion)
        .where(TaskGuidelineVersion.task_id == task.id)
        .values(reviewer_guideline_text=f"Grade by {CANARY}")
    )
    await db.commit()
    return task


def _assert_bare(response: httpx.Response, *task_ids: uuid.UUID | str) -> None:
    for word in (CANARY, GUIDE, FILE_NAME, "Reviewed task", *map(str, task_ids)):
        assert word not in response.text


async def test_an_annotator_creating_a_task_gets_only_its_own_id(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 以標記員身分建立任務只拿回自己的任務 ID."""
    reviewed = await _reviewed_task(account_db)
    annotator = await sign_in(client, account_db, "a@example.com", Role(reviewed.id, "annotator"))
    files: list[FilePart] = [("annotatorAttachments", FILE_NAME, b"%PDF-1.7\n")]

    response = await send_create(annotator, payload(annotatorGuidelineText=GUIDE), files)

    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert set(data) == {"taskId", "datasetRecordCount"}
    assert data["taskId"] != str(reviewed.id)
    _assert_bare(response, reviewed.id)
    assert_no_answer(response.json(), reviewed.id)


async def test_a_conflict_and_a_refusal_carry_no_task_text_or_file(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """``409`` and ``400`` name no task, guideline text or file (api-contract §欄位遮蔽)."""
    reviewed = await _reviewed_task(account_db)
    annotator = await sign_in(client, account_db, "a@example.com", Role(reviewed.id, "annotator"))
    key = str(uuid.uuid4())
    body = payload(annotatorGuidelineText=GUIDE)
    files: list[FilePart] = [("annotatorAttachments", FILE_NAME, b"%PDF-1.7\n")]
    first = await send_create(annotator, body, files, key=key)
    created = first.json()["data"]["taskId"]

    conflict = await send_create(
        annotator, payload(annotatorGuidelineText=GUIDE + "!"), files, key=key
    )
    invalid = await send_create(
        annotator,
        payload(annotatorGuidelineText=GUIDE, samplingValue=0),
        [("annotatorAttachments", FILE_NAME.replace(".pdf", ".gif"), b"GIF89a")],
    )

    assert (conflict.status_code, invalid.status_code) == (409, 400)
    for response in (conflict, invalid):
        _assert_bare(response, reviewed.id, created)
