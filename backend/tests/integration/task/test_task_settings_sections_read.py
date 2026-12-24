"""Reading the guideline, sampling and review sections of a task's settings (spec task-settings
"讀取任務設定只回存著的設定值與版本", "基本資料重設的抽樣筆數標到下一次儲存抽樣設定";
api-contract §getTaskSettingsDetail).

The task is created through ``POST /api/v1/tasks`` with attachments in both groups, so the
guideline reads a real version 1. The review section is only a count of the effective
roster: a disabled reviewer's roster row is kept but does not count. No layer of the
response carries an identifier or an Email.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from tests.factories.accounts import add_user
from tests.factories.datasets import CANARIES, source_file
from tests.factories.tasks import add_membership
from tests.support.agreement import sampling_body
from tests.support.bound_dataset import bind_dataset
from tests.support.task_create import MARKDOWN, PDF, FilePart
from tests.support.task_create_dataset import canary_request, send_dataset
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_settings import (
    DETAIL_KEYS,
    basic_info_path,
    create_task,
    guideline_fields,
    label_config_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    send_guideline,
    set_sampling,
    set_status,
)
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

FILES: list[FilePart] = [
    ("annotatorAttachments", "steps.pdf", PDF),
    ("annotatorAttachments", "notes.md", MARKDOWN),
    ("reviewerAttachments", "grading.pdf", PDF),
]


def _keys(value: object) -> list[str]:
    """Return every object key at any depth of ``value``."""
    if isinstance(value, dict):
        return [key for key, inner in value.items() for key in (key, *_keys(inner))]
    if isinstance(value, list):
        return [key for inner in value for key in _keys(inner)]
    return []


async def test_the_guideline_and_sampling_are_read_as_stored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(
        client,
        account_db,
        files=FILES,
        annotatorGuidelineText="Read it all.",
        reviewerGuidelineText="Check the label.",
        forceGuideline=True,
    )

    data = await read_detail(leader, task_id)

    assert data["guideline"] == {
        "versionNo": 1,
        "forceGuideline": True,
        "annotator": {
            "text": "Read it all.",
            "attachments": [
                {
                    "index": 0,
                    "fileName": "steps.pdf",
                    "mediaType": "application/pdf",
                    "byteSize": len(PDF),
                },
                {
                    "index": 1,
                    "fileName": "notes.md",
                    "mediaType": "text/markdown",
                    "byteSize": len(MARKDOWN),
                },
            ],
        },
        "reviewer": {
            "text": "Check the label.",
            "attachments": [
                {
                    "index": 0,
                    "fileName": "grading.pdf",
                    "mediaType": "application/pdf",
                    "byteSize": len(PDF),
                }
            ],
        },
    }
    assert data["sampling"] == {
        "samplingValue": 12,
        "latestRoundItemCount": None,
        "minAnnotators": 2,
        "isolationEnabled": True,
        "isolationLastChange": None,
        "agreementThresholds": [
            {
                "outputType": "single_label",
                "targetThreshold": None,
                "effectiveThreshold": 0.8,
                "wasReset": False,
            }
        ],
    }
    assert data["review"] == {"reviewerCount": 0, "arbiterCount": 0}
    assert data["resetSettings"] == []


async def test_the_sampling_says_how_many_items_the_latest_round_drew(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 讀取設定帶最新回合的實際筆數."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    await set_sampling(account_db, task_id, 30)
    for item_count in (7, 20):
        await add_trial_round(account_db, task_id, item_count=item_count, ended=True)
    await set_status(account_db, task_id, "waiting_iaa_confirmation")

    async def read() -> list[tuple[int, int | None]]:
        samplings = [(await read_detail(b, task_id))["sampling"] for b in (leader, reviewer)]
        return [(s["samplingValue"], s["latestRoundItemCount"]) for s in samplings]

    assert await read() == [(30, 20), (30, 20)]
    await close_current_cycle(account_db, task_id)
    assert await read() == [(30, None), (30, None)]


async def _reviewer(
    db: AsyncSession, task_id: uuid.UUID, email: str, status: Any, order: int, arbiter: bool
) -> None:
    user = await add_user(db, email=email)
    membership = await add_membership(
        db, task_id=task_id, user_id=user.id, task_role="reviewer", membership_status=status
    )
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id,
            reviewer_membership_id=membership.id,
            can_arbitrate=arbiter,
            sort_order=order,
        )
    )
    await db.commit()


async def test_the_review_section_counts_only_active_reviewers_on_the_roster(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    await _reviewer(account_db, task_id, "r1@example.com", "active", 0, False)
    await _reviewer(account_db, task_id, "r2@example.com", "active", 1, True)
    await _reviewer(account_db, task_id, "r3@example.com", "disabled", 2, True)
    await add_membership(
        account_db,
        task_id=task_id,
        user_id=(await add_user(account_db, email="r4@example.com")).id,
        task_role="reviewer",
    )

    data = await read_detail(leader, task_id)

    assert data["review"] == {"reviewerCount": 2, "arbiterCount": 1}


async def test_a_reviewer_reads_the_same_keys_and_no_identifier_or_email(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 專案負責人與審核員讀到相同的欄位集合 (the three sections)."""
    leader, task_id = await create_task(client, account_db, files=FILES)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    first = await read_detail(leader, task_id)
    second = await read_detail(reviewer, task_id)

    assert set(first) == set(second) == DETAIL_KEYS
    assert first == second
    keys = _keys(first)
    assert not [key for key in keys if key.endswith("Id") or key.lower() == "email"]
    assert "object_key" not in str(first) and "objectKey" not in keys
    assert "@example.com" not in str(first)


async def test_a_basic_info_reset_of_the_sample_is_marked_until_the_sampling_is_saved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 基本資料重設的抽樣筆數標到下一次儲存抽樣設定 (the mark)."""
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)
    body = {
        "revision": detail["revision"],
        "name": detail["name"],
        "categories": ["classification", "generation"],
        "inputType": detail["inputType"],
        "outputTypes": ["single_label", "free_text"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
        "acknowledgeResets": True,
    }

    response = await send(leader, "PUT", basic_info_path(task_id), body)

    assert response.status_code == 200, response.text
    saved = response.json()["data"]
    assert saved["resetSettings"] == ["samplingValue"]
    assert saved["sampling"]["samplingValue"] != 12
    assert (await read_detail(leader, task_id))["resetSettings"] == ["samplingValue"]


async def test_a_name_only_save_leaves_no_reset_mark(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)
    body = {
        "revision": detail["revision"],
        "name": "Another name",
        "categories": detail["categories"],
        "inputType": detail["inputType"],
        "outputTypes": detail["outputTypes"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
        "acknowledgeResets": False,
    }

    response = await send(leader, "PUT", basic_info_path(task_id), body)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["resetSettings"] == []


async def test_the_total_is_the_bound_version_and_never_the_declared_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 設定帶真實的總筆數."""
    leader, task_id = await create_task(client, account_db, datasetRecordCount=1_200)
    rows = [{"text": f"text {row}", "label": "a"} for row in range(1_198)]
    await bind_dataset(account_db, task_id, files=[source_file(rows, public=["text", "label"])])
    reviewer = await sign_in(client, account_db, "r@example.com")
    member = await add_membership(
        account_db,
        task_id=task_id,
        user_id=await user_id_of(account_db, "r@example.com"),
        task_role="reviewer",
    )
    detail = await read_detail(leader, task_id)
    assert detail["totalItemCount"] == 1_198
    assert (await read_detail(reviewer, task_id))["totalItemCount"] == 1_198

    async def saved(path: str, body: dict[str, Any]) -> int:
        body["revision"] = (await read_detail(leader, task_id))["revision"]
        response = await send(leader, "PUT", path, body)
        assert response.status_code == 200, response.text
        return int(response.json()["data"]["totalItemCount"])

    kept = ("name", "categories", "inputType", "outputTypes", "fieldRoles", "listTitle")
    basic = {key: detail[key] for key in (*kept, "threadFields")} | {"acknowledgeResets": False}
    label = {"config": detail["config"], "configFileName": None}
    assert await saved(basic_info_path(task_id), {**basic, "name": "New name"}) == 1_198
    assert await saved(label_config_path(task_id), label) == 1_198
    assert await saved(sampling_path(task_id), sampling_body(detail, samplingValue=5)) == 1_198
    roster = {"reviewers": [{"membershipId": str(member.id), "arbiter": False}]}
    assert await saved(roster_path(task_id), roster) == 1_198
    fields = guideline_fields(await read_detail(leader, task_id), annotatorGuidelineText="New.")
    guideline = await send_guideline(leader, task_id, fields)
    assert guideline.status_code == 200, guideline.text
    assert guideline.json()["data"]["totalItemCount"] == 1_198


async def test_the_settings_name_no_protected_column(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 設定裡沒有受保護欄位的名稱."""
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    files, roles = canary_request(4)
    created = await send_dataset(leader, files, fieldRoles=roles)
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    reviewer = await sign_in(audit_client, audit_db, "r@example.com", Role(task_id, "reviewer"))

    data = await read_detail(reviewer, task_id)

    assert (data["fieldRoles"], data["totalItemCount"]) == ({"text": "input"}, 4)
    assert not any(canary in str(data) for canary in CANARIES.values())
