"""``POST /api/v1/tasks``: what a creation stores (spec task-creation "建立時一次完成四件事並
建出草稿"; clarification Q5, Q13).

There is no endpoint that reads a task yet (#763, #766), so the stored task, its versions
and its membership are read from the test database, the attachments from the upload
storage, and the task list through ``listTasks``. Acceptance IDs marked partial cover the
platform half; the task-detail half is handed over.
"""

import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_storage import UploadStorage
from app.modules.task.guideline_attachments import guideline_scope
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMembership,
)
from tests.support.browser import Browser
from tests.support.task_create import (
    PDF,
    FilePart,
    fragment,
    payload,
    row_counts,
    send_create,
)
from tests.support.task_list import item_ids, list_tasks, sign_in, user_id_of
from tests.support.task_settings import read_detail

pytestmark = pytest.mark.integration


def _task_id(response: httpx.Response) -> uuid.UUID:
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


async def _stored(db: AsyncSession, task_id: uuid.UUID) -> tuple[Task, TaskGuidelineVersion]:
    await db.rollback()
    task = await db.get_one(Task, task_id)
    guideline = await db.get_one(TaskGuidelineVersion, task.current_guideline_version_id)
    return task, guideline


@pytest.fixture
async def member(client: httpx.AsyncClient, account_db: AsyncSession) -> Browser:
    return await sign_in(client, account_db, "a@example.com")


async def test_a_created_task_is_a_draft(member: Browser, account_db: AsyncSession) -> None:
    """[03-02-S204] Scenario: 建立出來的任務是草稿."""
    task_id = _task_id(await send_create(member, payload(name="  Draft one  ")))

    task, _ = await _stored(account_db, task_id)
    rows = (await list_tasks(member)).json()["data"]["items"]

    assert (task.status, task.name) == ("draft", "  Draft one  ")
    assert [(r["id"], r["status"], r["annotationStage"]) for r in rows] == [
        (str(task_id), "draft", None)
    ]


async def test_the_creator_becomes_its_only_project_leader(
    client: httpx.AsyncClient, member: Browser, account_db: AsyncSession
) -> None:
    """[03-02-S199] (partial) Scenario: 建立成功後成為專案負責人."""
    other = await sign_in(client, account_db, "b@example.com")

    task_id = _task_id(await send_create(member))

    memberships = (
        await account_db.scalars(select(TaskMembership).where(TaskMembership.task_id == task_id))
    ).all()
    creator = await user_id_of(account_db, "a@example.com")
    assert [(m.user_id, m.task_role, m.membership_status) for m in memberships] == [
        (creator, "project_leader", "active")
    ]
    own = (await list_tasks(member)).json()["data"]["items"]
    assert [(row["id"], row["canDelete"]) for row in own] == [(str(task_id), True)]
    assert item_ids(await list_tasks(other)) == []


async def test_the_sampling_settings_are_stored(member: Browser, account_db: AsyncSession) -> None:
    """[03-02-S188] (partial) Scenario: 抽樣設定在任務詳情看到同一份."""
    task_id = _task_id(await send_create(member, payload(samplingValue=7, isolationEnabled=False)))

    task, _ = await _stored(account_db, task_id)

    assert (task.sampling_value, task.isolation_enabled) == (7, False)
    assert task.created_by_user_id == await user_id_of(account_db, "a@example.com")
    assert task.created_at is not None


async def test_the_annotator_guideline_and_its_attachment_are_stored(
    member: Browser, account_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-02-S200] (partial) Scenario: 標記說明存進任務."""
    content = PDF + "先讀完整句".encode()
    body = payload(annotatorGuidelineText="先讀完整句", reviewerGuidelineText="")

    task_id = _task_id(
        await send_create(member, body, [("annotatorAttachments", "guide.pdf", content)])
    )

    _, guideline = await _stored(account_db, task_id)
    assert guideline.version_no == 1
    assert guideline.annotator_guideline_text == "先讀完整句"
    [asset] = guideline.annotator_guideline_assets
    assert (asset["filename"], asset["byte_size"], asset["media_type"]) == (
        "guide.pdf",
        len(content),
        "application/pdf",
    )
    storage = UploadStorage(tmp_path / "uploads")
    with storage.open(guideline_scope(task_id), asset["object_key"]) as stored:
        assert stored.read() == content
    assert (guideline.reviewer_guideline_text, guideline.reviewer_guideline_assets) == ("", [])


@pytest.mark.parametrize(
    ("annotator", "reviewer", "files", "expected"),
    [
        ("", "", [], ("", 0, "", 0)),
        ("標記說明內容", "", [], ("標記說明內容", 0, "", 0)),
        ("", "審核說明內容", [], ("", 0, "審核說明內容", 0)),
        ("", "", [("annotatorAttachments", "guide.pdf", PDF)], ("", 1, "", 0)),
    ],
    ids=[
        "第四步整步可以空著",
        "只填標記員說明也可以",
        "只填審核員說明也可以",
        "只上傳檔案不填說明也可以",
    ],
)
async def test_step_four_may_be_partly_or_wholly_empty(
    member: Browser,
    account_db: AsyncSession,
    annotator: str,
    reviewer: str,
    files: list[FilePart],
    expected: tuple[str, int, str, int],
) -> None:
    """Scenarios: 第四步整步可以空著, 只填標記員說明也可以, 只填審核員說明也可以,
    只上傳檔案不填說明也可以 (the platform half)."""
    body = payload(annotatorGuidelineText=annotator, reviewerGuidelineText=reviewer)

    task_id = _task_id(await send_create(member, body, files))

    task, guideline = await _stored(account_db, task_id)
    assert (
        guideline.annotator_guideline_text,
        len(guideline.annotator_guideline_assets),
        guideline.reviewer_guideline_text,
        len(guideline.reviewer_guideline_assets),
    ) == expected
    assert (guideline.version_no, task.force_guideline) == (1, False)


async def test_the_step_two_configuration_is_stored_as_version_one(
    member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: 第二步的設定存成第 1 版."""
    body = payload(
        fieldRoles={"text": "input", "label": "output", "source": "unused"},
        datasetRecordCount=100,
    )

    task_id = _task_id(await send_create(member, body))

    await account_db.rollback()
    versions = (
        await account_db.scalars(
            select(TaskConfigVersion).where(TaskConfigVersion.task_id == task_id)
        )
    ).all()
    assert [v.version_no for v in versions] == [1]
    stored: dict[str, Any] = versions[0].config_payload
    assert stored["categories"] == ["classification"]
    assert stored["input_type"] == "single_item"
    assert stored["outputs"] == ["single_label"]
    assert stored["output_configs"] == {"single_label": fragment("single_label")}
    assert stored["field_role_map"] == {"text": "input", "label": "output"}
    assert stored["dataset_record_count"] == 100
    assert item_ids(await list_tasks(member, outputType="single_label")) == [task_id]
    assert item_ids(await list_tasks(member, outputType="multi_label")) == []


TURNS = {
    "column": "turns",
    "text": "text",
    "speaker": "speaker",
    "turnId": "turn_id",
    "replyTo": None,
}
"""What the New Task page sends for a dialogue: only the column itself has a role."""


async def test_a_dialogue_task_is_created(member: Browser, account_db: AsyncSession) -> None:
    """Scenario: 對話串任務建立得起來 (the platform half)."""
    task_id = _task_id(
        await send_create(member, payload(fieldRoles={"turns": "input"}, threadFields=TURNS))
    )

    detail = await read_detail(member, task_id)

    assert detail["threadFields"] == TURNS
    assert detail["fieldRoles"] == {"turns": "input"}


async def test_a_thread_column_without_a_role_is_the_only_problem(
    member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: 對話串指到沒有的欄位."""
    body = payload(fieldRoles={"turns": "input"}, threadFields={**TURNS, "column": "missing"})

    response = await send_create(member, body)

    assert response.status_code == 400, response.text
    assert [(e["field"], e["code"]) for e in response.json()["errors"]] == [
        ("payload.threadFields.column", "not_a_column")
    ]
    assert set((await row_counts(account_db)).values()) == {0}
