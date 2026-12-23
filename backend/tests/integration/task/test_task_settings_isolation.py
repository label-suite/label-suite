"""The task-settings endpoints reach no answer (spec task-settings "標記員從設定端點取不到任何設定
或答案"; Hard Rule 6; api-contract 各端點 §測試集答案隔離).

The task is created through ``POST /api/v1/tasks`` with the canary in a label name, a
column name, the reviewer guideline text and a reviewer attachment's file name. An
annotator alone is refused at the cell step by every settings endpoint, and the refusal
carries no canary, task name, role or key. A member who is both annotator and reviewer
reads the settings as a reviewer: both guideline groups, attachments by index and never a
storage key, and ``data`` is exactly the allowlist.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.agreement import create_sequence_task, sampling_body, store_thresholds
from tests.support.browser import Browser
from tests.support.task_authz import ANSWER_WORDS, assert_status
from tests.support.task_create import PDF, FilePart, config_for
from tests.support.task_list import Role, set_task_cell, sign_in
from tests.support.task_settings import (
    DETAIL_KEYS,
    attachment_path,
    basic_info_path,
    create_task,
    detail_path,
    guideline_fields,
    impact_path,
    label_config_path,
    options_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    send_guideline,
    version_count,
)

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"
NAME = "Canary task"
REFUSAL_WORDS = (CANARY, NAME, "annotator", "task.detail.view", "task.detail.edit")


async def _canary_task(client: httpx.AsyncClient, db: AsyncSession) -> uuid.UUID:
    config = config_for("single_item", ["single_label"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = CANARY
    files: list[FilePart] = [("reviewerAttachments", f"{CANARY}.pdf", PDF)]
    _, task_id = await create_task(
        client,
        db,
        files=files,
        name=NAME,
        config=config,
        fieldRoles={"text": "input", CANARY: "output"},
        reviewerGuidelineText=f"Grade by {CANARY}",
    )
    return task_id


async def _reads(browser: Browser, task_id: uuid.UUID) -> list[httpx.Response]:
    return [
        await browser.request("GET", detail_path(task_id)),
        await browser.request("GET", options_path(task_id)),
    ]


async def test_an_annotator_cannot_download_either_guideline_group(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員下載不到任何一組指引附件."""
    task_id = await _canary_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    for stored_on in (False, True):
        if stored_on:
            await set_task_cell(matrix_db, "annotator", "task.detail.view", True)
        for group in ("annotator", "reviewer"):
            response = await annotator.request("GET", attachment_path(task_id, 1, group, 0))
            assert_status(response, 403, "PERMISSION_DENIED")
            assert not response.content.startswith(b"%PDF")
            for word in (*REFUSAL_WORDS, f"{CANARY}.pdf", str(task_id), *ANSWER_WORDS):
                assert word not in response.text


async def test_an_annotator_alone_is_refused_by_the_reads_without_any_content(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員在五個端點都被擋在格那一步 (the reads)."""
    task_id = await _canary_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    for response in await _reads(annotator, task_id):
        assert_status(response, 403, "PERMISSION_DENIED")
        for word in (*REFUSAL_WORDS, str(task_id), *ANSWER_WORDS):
            assert word not in response.text


async def test_an_annotator_who_reviews_reads_the_guideline_as_a_reviewer_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 設定讀取不含答案; the reviewer group goes to reviewers, never a storage key."""
    task_id = await _canary_task(client, account_db)
    member = await sign_in(
        client, account_db, "m@example.com", Role(task_id, "annotator"), Role(task_id, "reviewer")
    )

    detail, options = await _reads(member, task_id)

    assert detail.status_code == 200, detail.text
    assert options.status_code == 200, options.text
    data = detail.json()["data"]
    assert set(data) == DETAIL_KEYS
    assert data["guideline"]["reviewer"]["text"] == f"Grade by {CANARY}"
    (attachment,) = data["guideline"]["reviewer"]["attachments"]
    assert set(attachment) == {"index", "fileName", "mediaType", "byteSize"}
    assert "object_key" not in detail.text and "objectKey" not in detail.text
    assert CANARY not in options.text
    for word in ANSWER_WORDS:
        assert word not in detail.text


async def test_an_annotator_alone_is_refused_by_the_writes_without_any_content(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員在五個端點都被擋在格那一步 (the writes)."""
    task_id = await _canary_task(client, account_db)
    leader = Browser(client)
    assert (await leader.sign_in("leader@example.com")).status_code == 201
    before = await read_detail(leader, task_id)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    await set_task_cell(matrix_db, "annotator", "task.detail.edit", True)
    draft = {
        "revision": before["revision"],
        "name": NAME,
        "categories": before["categories"],
        "inputType": before["inputType"],
        "outputTypes": before["outputTypes"],
        "fieldRoles": before["fieldRoles"],
        "listTitle": before["listTitle"],
        "threadFields": None,
    }
    label_config = {
        "revision": before["revision"],
        "config": before["config"],
        "configFileName": None,
    }
    sampling = {
        "revision": before["revision"],
        "samplingValue": 20,
        "minAnnotators": 3,
        "isolationEnabled": False,
        "confirmIsolationOff": True,
        "agreementThresholds": [],
    }
    roster = {
        "revision": before["revision"],
        "reviewers": [{"membershipId": str(uuid.uuid4()), "arbiter": False}],
    }
    await set_task_cell(matrix_db, "annotator", "task.members.manage", True)
    writes = [
        ("PUT", roster_path(task_id), roster),
        ("PUT", sampling_path(task_id), sampling),
        ("POST", impact_path(task_id), draft),
        ("PUT", basic_info_path(task_id), {**draft, "acknowledgeResets": True}),
        ("PUT", label_config_path(task_id), label_config),
    ]

    responses = [await send(annotator, method, path, body) for method, path, body in writes]
    responses.append(
        await send_guideline(
            annotator,
            task_id,
            guideline_fields(before, reviewerGuidelineText=CANARY),
            [("reviewerAttachments", f"{CANARY}.pdf", b"%PDF-1.7")],
        )
    )
    for response in responses:
        assert_status(response, 403, "PERMISSION_DENIED")
        for word in (*REFUSAL_WORDS, str(task_id), *ANSWER_WORDS):
            assert word not in response.text
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1


async def test_the_roster_names_reach_only_the_member_managers(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核名冊的人選只給管理任務成員的人 (annotator and reviewer refused)."""
    task_id = await _canary_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    await set_task_cell(matrix_db, "annotator", "task.members.manage", True)

    for browser in (annotator, reviewer):
        response = await browser.request("GET", roster_path(task_id))
        assert_status(response, 403, "PERMISSION_DENIED")
        for word in (*REFUSAL_WORDS, "task.members.manage", str(task_id), "@example.com"):
            assert word not in response.text


async def test_an_annotator_never_learns_a_target_or_effective_threshold(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記員讀不到目標門檻與生效門檻; the leader's read is the control."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.4321})
    control = await leader.request("GET", detail_path(task_id))
    words = ("0.4321", "agreementThresholds", "targetThreshold", "effectiveThreshold")
    assert all(word in control.text for word in words)
    before = control.json()["data"]
    names = ("revision", "name", "categories", "inputType", "outputTypes", "fieldRoles")
    draft = {name: before[name] for name in (*names, "listTitle", "threadFields")}
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    responses = [
        *await _reads(annotator, task_id),
        await send(annotator, "POST", impact_path(task_id), draft),
        await send(annotator, "PUT", sampling_path(task_id), sampling_body(before)),
    ]

    assert len(responses) == 4
    for response in responses:
        assert assert_status(response, 403, "PERMISSION_DENIED")["data"] is None
        for word in words:
            assert word not in response.text
    assert await read_detail(leader, task_id) == before
