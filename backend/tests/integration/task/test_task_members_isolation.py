"""The member management endpoints reach no answer and no one's Email but the leader's
(spec task-members; Hard Rule 6; api-contract 各成員端點 §測試集答案隔離).

The task is created with the canary in the reviewer guideline, and a member's name carries
another canary. An annotator is refused at the cell step by every member endpoint, even
when the matrix stores the annotator's cell as on, and the refusal carries no canary,
Email, task name or permission key. The project leader's overview names members, never the
guideline or an answer.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import ANSWER_WORDS, assert_status
from tests.support.task_list import Role, set_task_cell, sign_in
from tests.support.task_members import (
    add_member,
    impact_path,
    invitation_path,
    invitations_path,
    membership_path,
    memberships_path,
    overview_path,
    resend_path,
    search_path,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"
NAME_CANARY = "NAME-CANARY"
MANAGE = "task.members.manage"


async def _canary_task(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, uuid.UUID]:
    leader, task_id = await create_task(client, db, reviewerGuidelineText=f"Grade by {CANARY}")
    await add_member(db, task_id, NAME_CANARY, "reviewer", email="hidden.person@example.com")
    return leader, task_id


async def test_an_annotator_is_refused_without_any_member_or_answer(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    _, task_id = await _canary_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    for stored_on in (False, True):
        if stored_on:
            await set_task_cell(matrix_db, "annotator", MANAGE, True)
        for path, params in (
            (overview_path(task_id), {}),
            (search_path(task_id), {"keyword": "hidden", "taskRole": "annotator"}),
        ):
            response = await annotator.request("GET", path, params=params)
            assert_status(response, 403, "PERMISSION_DENIED")
            for word in (CANARY, NAME_CANARY, "hidden.person", MANAGE, str(task_id)):
                assert word not in response.text


async def test_the_leaders_overview_carries_no_guideline_or_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await _canary_task(client, account_db)

    response = await leader.request("GET", overview_path(task_id))

    assert response.status_code == 200, response.text
    assert NAME_CANARY in response.text
    assert CANARY not in response.text
    for word in ANSWER_WORDS:
        assert word not in response.text


async def test_an_annotator_cannot_change_members_even_with_the_cell_stored_on(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    _, task_id = await _canary_task(client, account_db)
    target = await add_member(account_db, task_id, "Target")
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    await set_task_cell(matrix_db, "annotator", MANAGE, True)

    responses = [
        await annotator.request(
            "POST",
            memberships_path(task_id),
            csrf=True,
            json={"userId": str(target.user_id), "taskRole": "reviewer"},
        ),
        await annotator.request(
            "PUT", status_path(task_id, target.id), csrf=True, json={"status": "disabled"}
        ),
        await annotator.request("DELETE", membership_path(task_id, target.id), csrf=True),
        await annotator.request("GET", impact_path(task_id, target.id)),
        await annotator.request(
            "POST",
            invitations_path(task_id),
            csrf=True,
            json={"email": "x@example.com", "taskRole": "reviewer"},
        ),
        await annotator.request("POST", resend_path(task_id, uuid.uuid4()), csrf=True),
        await annotator.request("DELETE", invitation_path(task_id, uuid.uuid4()), csrf=True),
    ]

    for response in responses:
        assert_status(response, 403, "PERMISSION_DENIED")
        for word in (CANARY, NAME_CANARY, "hidden.person", MANAGE, str(target.id)):
            assert word not in response.text
