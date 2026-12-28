"""Accepting a task invitation (spec task-invitations "接受邀請只認登入者目前的 Email 且不透露
任務"; api-contract §createTaskInvitationAcceptance; clarification Q6).

Only the signed-in account's current Email equal to the invited Email accepts; then the
account becomes an active member with the role and the invitation is settled. Every other
case answers ``accepted: false`` and changes nothing; ``linkInvalid`` says whether the link is
dead (``test_task_invitation_expiry.py`` has every way it can be). The answer never names the task.
"""

import uuid

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskMemberInvitation, TaskMembership
from tests.support.browser import Browser
from tests.support.invitations import ACCEPTED, LINK_INVALID, NOTHING_TO_SAY
from tests.support.profile import assert_error
from tests.support.random_text import without_random
from tests.support.review_floor import add_floor
from tests.support.task_authz import assert_status
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_members import add_invitation, add_member
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

PATH = "/api/v1/task-invitation-acceptances"
CODE = "invite-code-123"


async def _accept(browser: Browser, code: str = CODE, *, csrf: bool = True) -> httpx.Response:
    return await browser.request("POST", PATH, csrf=csrf, json={"token": code})


async def _invited(
    client: httpx.AsyncClient, db: AsyncSession, email: str = "ann@example.com"
) -> tuple[uuid.UUID, uuid.UUID]:
    _, task_id = await create_task(client, db, name="Secret project")
    leader = await user_id_of(db, "leader@example.com")
    invitation = await add_invitation(db, task_id, email, "reviewer", leader, token=CODE)
    return task_id, invitation.id


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[int, list[str]]:
    await db.rollback()
    invitations = await db.scalar(select(func.count()).select_from(TaskMemberInvitation))
    roles = (
        await db.scalars(
            select(TaskMembership.membership_status).where(
                TaskMembership.task_id == task_id, TaskMembership.task_role == "reviewer"
            )
        )
    ).all()
    return invitations or 0, list(roles)


async def test_the_invited_email_accepts_and_becomes_an_active_member(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 受邀者登入後成員資格變啟用."""
    task_id, _ = await _invited(client, account_db)
    invitee = await sign_in(client, account_db, "ann@example.com")

    response = await _accept(invitee)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == ACCEPTED
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Secret project" not in response.text and str(task_id) not in response.text
    assert await _state(account_db, task_id) == (0, ["active"])
    assert (await invitee.request("GET", f"/api/v1/tasks/{task_id}")).status_code == 200


async def test_the_answer_is_the_same_when_reviews_were_waiting(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 接手審核時回應仍然相同."""
    answers, waiting = [], ([], [None, None])
    for number, pending in enumerate(waiting):
        floor = await add_floor(
            client, account_db, reviewers=0, pending=pending, slots=0, name=f"n{number}-"
        )
        leader = (await account_db.get_one(Task, floor.ready.id)).created_by_user_id
        email, code = f"new{number}@example.com", f"{CODE}-{number}"
        await add_invitation(account_db, floor.ready.id, email, "reviewer", leader, token=code)
        invitee = await sign_in(client, account_db, email)

        response = await _accept(invitee, code)

        answers.append((without_random(response.text), response.json()["data"]))
        taken = await floor.pending()
        assert (sum(taken.values()), None in taken) == (len(pending), False)

    assert answers[0] == answers[1]
    assert answers[0][1] == ACCEPTED


async def test_another_email_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用別的 Email 登入不算接受邀請."""
    task_id, _ = await _invited(client, account_db)
    other = await sign_in(client, account_db, "bob@example.com")

    response = await _accept(other)

    assert response.json()["data"] == NOTHING_TO_SAY
    assert await _state(account_db, task_id) == (1, [])


async def test_an_unknown_or_removed_code_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task_id, invitation_id = await _invited(client, account_db)
    invitee = await sign_in(client, account_db, "ann@example.com")

    unknown = await _accept(invitee, "not-the-code")
    await account_db.execute(
        TaskMemberInvitation.__table__.delete().where(TaskMemberInvitation.id == invitation_id)
    )
    await account_db.commit()
    removed = await _accept(invitee)

    assert unknown.json()["data"] == LINK_INVALID
    assert removed.json()["data"] == LINK_INVALID
    assert await _state(account_db, task_id) == (0, [])


async def test_an_archived_task_cannot_be_joined(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task_id, _ = await _invited(client, account_db)
    leader = await user_id_of(account_db, "leader@example.com")
    await account_db.execute(
        update(Task)
        .where(Task.id == task_id)
        .values(archived_at=Task.updated_at, archived_by_user_id=leader)
    )
    await account_db.commit()
    invitee = await sign_in(client, account_db, "ann@example.com")

    response = await _accept(invitee)

    assert response.json()["data"] == LINK_INVALID
    assert await _state(account_db, task_id) == (1, [])


async def test_a_holder_of_the_role_settles_the_invitation_without_a_second_row(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task_id, _ = await _invited(client, account_db)
    await add_member(account_db, task_id, "Ann", "reviewer", email="ann@example.com")
    invitee = Browser(client)
    assert (await invitee.sign_in("ann@example.com")).status_code == 201

    response = await _accept(invitee)

    assert response.json()["data"] == ACCEPTED
    assert await _state(account_db, task_id) == (0, ["active"])


async def test_a_caller_must_be_signed_in_and_send_the_csrf_header(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task_id, _ = await _invited(client, account_db)
    invitee = await sign_in(client, account_db, "ann@example.com")

    anonymous = await client.post(PATH, json={"token": CODE})
    no_csrf = await _accept(invitee, csrf=False)

    assert_status(anonymous, 401, "AUTH_REQUIRED")
    assert_error(no_csrf, 403, "CSRF_FAILED")
    assert await _state(account_db, task_id) == (1, [])


async def test_an_over_long_code_is_a_validation_failure_without_the_code(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await _invited(client, account_db)
    invitee = await sign_in(client, account_db, "ann@example.com")
    code = "C" * 129

    response = await _accept(invitee, code)

    assert_status(response, 422, "VALIDATION_FAILED")
    assert code not in response.text
