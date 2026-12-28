"""``GET /api/v1/tasks/{taskId}`` reaches no answer (spec task-detail "讀取任務詳情的回應碰不到
答案"; Hard Rule 6; api-contract §測試集答案隔離).

The task is created through ``POST /api/v1/tasks``, so the canary sits in content the task
really holds: the reviewer guideline text, a label name in ``config_payload`` and the file
name of an uploaded reviewer attachment. A member who is both annotator and reviewer
reads the task: the body never carries the canary and ``data`` is exactly the allowlist.
An annotator alone is refused and the refusal carries none of it either.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.task_authz import ANSWER_WORDS, assert_status
from tests.support.task_create import PDF, FilePart, config_for, payload, send_create
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"
FILE_NAME = f"{CANARY}.pdf"
NAME = "Canary task"


async def _canary_task(client: httpx.AsyncClient, db: AsyncSession) -> uuid.UUID:
    """Create a task whose reviewer guideline, label name and attachment name hold ``CANARY``."""
    config = config_for("single_item", ["single_label"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = CANARY
    leader = await sign_in(client, db, "leader@example.com")
    files: list[FilePart] = [("reviewerAttachments", FILE_NAME, PDF)]
    body = payload(name=NAME, config=config, reviewerGuidelineText=f"Grade by {CANARY}")

    response = await send_create(leader, body, files)

    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


async def test_an_annotator_who_reviews_reads_no_canary(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 讀取任務詳情的回應碰不到答案."""
    task_id = await _canary_task(client, account_db)
    member = await sign_in(
        client, account_db, "m@example.com", Role(task_id, "annotator"), Role(task_id, "reviewer")
    )

    response = await member.request("GET", f"/api/v1/tasks/{task_id}")

    assert response.status_code == 200, response.text
    assert CANARY not in response.text
    for word in ANSWER_WORDS:
        assert word not in response.text
    data = response.json()["data"]
    assert set(data) == {
        "id",
        "name",
        "status",
        "annotationStage",
        "currentRoundNo",
        "totalItemCount",
        "viewer",
    }
    assert set(data["viewer"]) == {
        "roles",
        "canEditSettings",
        "canManageMembers",
        "canManageLifecycle",
        "canViewDataset",
        "canReplaceDataset",
    }
    assert data["viewer"]["roles"] == ["reviewer", "annotator"]


async def test_an_annotator_alone_is_refused_without_any_task_content(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    task_id = await _canary_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    response = await annotator.request("GET", f"/api/v1/tasks/{task_id}")

    assert_status(response, 403, "PERMISSION_DENIED")
    for word in (CANARY, NAME, str(task_id), *ANSWER_WORDS):
        assert word not in response.text
