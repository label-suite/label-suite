"""Who the member management endpoints let in (spec task-members "成員管理端點依授權四段擋下";
security-agent-rules S3; api-contract 各成員端點 §錯誤; design D2).

Step 1 is ``401``; step 2 one ``404`` for every caller without an effective role; step 3
``403`` for a reviewer, an annotator and a leader whose ``task.members.manage`` cell is
closed, before any body or path parameter is read. There is no step-4 condition: the
endpoints work in every status of an open task. Nothing is written by any refusal.
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import MembershipStatus, TaskMembership
from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in, user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    impact_path,
    invitation_path,
    invitations_path,
    membership_path,
    memberships_path,
    overview,
    overview_path,
    resend_path,
    search_path,
    status_path,
)
from tests.support.task_settings import create_task, set_status

pytestmark = pytest.mark.integration

NAME = "Sentiment review"
MANAGE = "task.members.manage"
Call = Callable[..., Awaitable[httpx.Response]]


@dataclass(frozen=True)
class Endpoint:
    """One member endpoint: how to call it for a task and a target row.

    Attributes:
        name: The test id.
        call: Sends the request as ``(browser, task_id, target)``.
        ok: The status of a valid call by the project leader.
    """

    name: str
    call: Call
    ok: int = 200


def _get(path: Callable[[uuid.UUID | str], str], **params: str) -> Call:
    async def call(browser: Browser, task_id: Any, _: Any) -> httpx.Response:
        return await browser.request("GET", path(task_id), params=params)

    return call


async def _add(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    body = {"userId": str(target.user_id), "taskRole": "reviewer"}
    return await browser.request("POST", memberships_path(task_id), csrf=csrf, json=body)


async def _disable(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    body = {"status": "disabled"}
    return await browser.request("PUT", status_path(task_id, target.id), csrf=csrf, json=body)


async def _remove(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    return await browser.request("DELETE", membership_path(task_id, target.id), csrf=csrf)


async def _impact(browser: Browser, task_id: Any, target: TaskMembership) -> httpx.Response:
    return await browser.request("GET", impact_path(task_id, target.id))


async def _invite(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    body = {"email": "invitee@example.com", "taskRole": "annotator"}
    return await browser.request("POST", invitations_path(task_id), csrf=csrf, json=body)


async def _uninvite(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    invitation = INVITATIONS[target.id]
    return await browser.request("DELETE", invitation_path(task_id, invitation), csrf=csrf)


async def _send_again(
    browser: Browser, task_id: Any, target: TaskMembership, csrf: bool = True
) -> httpx.Response:
    return await browser.request("POST", resend_path(task_id, INVITATIONS[target.id]), csrf=csrf)


INVITATIONS: dict[uuid.UUID, uuid.UUID] = {}
"""The pending invitation ``_target`` writes next to each target membership."""


ENDPOINTS: list[Endpoint] = [
    Endpoint("overview", _get(overview_path)),
    Endpoint("search", _get(search_path, keyword="ab", taskRole="annotator")),
    Endpoint("add", _add, ok=201),
    Endpoint("status", _disable),
    Endpoint("remove", _remove, ok=204),
    Endpoint("impact", _impact),
    # No mail service in this app: an authorized invitation gets past the cell and stops
    # at the deployment check, which only the project leader can reach.
    Endpoint("invite", _invite, ok=409),
    Endpoint("send again", _send_again, ok=409),
    Endpoint("uninvite", _uninvite, ok=204),
]
"""Every member endpoint, each with a valid call."""

_IDS = [endpoint.name for endpoint in ENDPOINTS]


def _comparable(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def _target(db: AsyncSession, task_id: uuid.UUID) -> TaskMembership:
    """Return an annotator membership the calls may act on, with a pending invitation."""
    target = await add_member(db, task_id, "Target")
    leader = await user_id_of(db, "leader@example.com")
    invitation = await add_invitation(db, task_id, "pending@example.com", "reviewer", leader)
    INVITATIONS[target.id] = invitation.id
    return target


@pytest.mark.parametrize("endpoint", ENDPOINTS, ids=_IDS)
async def test_a_caller_without_a_session_must_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession, endpoint: Endpoint
) -> None:
    _, task_id = await create_task(client, account_db)
    target = await _target(account_db, task_id)

    response = await endpoint.call(Browser(client), task_id, target)

    assert_status(response, 401, "AUTH_REQUIRED")
    assert NAME not in response.text


@pytest.mark.parametrize("endpoint", ENDPOINTS, ids=_IDS)
async def test_every_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, endpoint: Endpoint
) -> None:
    leader, task_id = await create_task(client, account_db)
    target = await _target(account_db, task_id)
    creator = await add_creator(account_db)
    archived = await add_task(account_db, created_by=creator, archived_by=creator)
    archived_leader = await sign_in(
        client, account_db, "z@example.com", Role(archived.id, "project_leader")
    )
    outsider = await sign_in(client, account_db, "o@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    lapsing: tuple[MembershipStatus, ...] = ("disabled", "invited", "removed")
    lapsed = [
        await sign_in(
            client, account_db, f"l{i}@example.com", Role(task_id, "project_leader", status)
        )
        for i, status in enumerate(lapsing)
    ]
    calls: list[tuple[Browser, uuid.UUID | str]] = [
        (leader, uuid.uuid4()),
        (archived_leader, archived.id),
        (leader, "not-a-uuid"),
        (outsider, task_id),
        *[(browser, task_id) for browser in lapsed],
        (admin, task_id),
    ]

    responses = [await endpoint.call(b, t, target) for b, t in calls]

    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert NAME not in response.text
    assert all(_comparable(r) == _comparable(responses[0]) for r in responses)


def _assert_bare_refusal(response: httpx.Response) -> None:
    assert_status(response, 403, "PERMISSION_DENIED")
    for word in (NAME, "annotator", "reviewer", "project_leader", MANAGE, "@example.com"):
        assert word not in response.text


@pytest.mark.parametrize("endpoint", ENDPOINTS, ids=_IDS)
async def test_a_reviewer_an_annotator_and_a_closed_cell_are_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, endpoint: Endpoint
) -> None:
    """Scenarios: 審核員改不到成員資料; 管理任務成員那一格被關掉."""
    leader, task_id = await create_task(client, account_db)
    target = await _target(account_db, task_id)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    before = await overview(leader, task_id)

    _assert_bare_refusal(await endpoint.call(reviewer, task_id, target))
    _assert_bare_refusal(await endpoint.call(annotator, task_id, target))
    await set_task_cell(matrix_db, "project_leader", MANAGE, False)
    _assert_bare_refusal(await endpoint.call(leader, task_id, target))
    await set_task_cell(matrix_db, "project_leader", MANAGE, True)

    assert await overview(leader, task_id) == before


STATUSES: list[TaskStatus] = [
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
]


@pytest.mark.parametrize("endpoint", ENDPOINTS, ids=_IDS)
@pytest.mark.parametrize("status", STATUSES)
async def test_every_status_of_an_open_task_is_let_in(
    client: httpx.AsyncClient, account_db: AsyncSession, endpoint: Endpoint, status: TaskStatus
) -> None:
    """Clarification Q6: members change in any status; no step-4 condition."""
    leader, task_id = await create_task(client, account_db)
    target = await _target(account_db, task_id)
    await set_status(account_db, task_id, status)

    response = await endpoint.call(leader, task_id, target)

    assert response.status_code == endpoint.ok, response.text


async def test_a_reviewer_with_a_malformed_membership_id_still_gets_only_a_refusal(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    for response in (
        await reviewer.request("GET", impact_path(task_id, "abc")),
        await reviewer.request(
            "PUT", status_path(task_id, "abc"), csrf=True, json={"status": "bogus"}
        ),
        await reviewer.request("POST", memberships_path(task_id), csrf=True, content=b"{"),
    ):
        _assert_bare_refusal(response)


WRITES = [
    endpoint
    for endpoint in ENDPOINTS
    if endpoint.name in {"add", "status", "remove", "invite", "send again", "uninvite"}
]


@pytest.mark.parametrize("endpoint", WRITES, ids=[endpoint.name for endpoint in WRITES])
async def test_a_missing_csrf_header_is_refused_before_the_route(
    client: httpx.AsyncClient, account_db: AsyncSession, endpoint: Endpoint
) -> None:
    leader, task_id = await create_task(client, account_db)
    target = await _target(account_db, task_id)
    before = await overview(leader, task_id)

    response = await endpoint.call(leader, task_id, target, csrf=False)

    assert_status(response, 403, "CSRF_FAILED")
    assert await overview(leader, task_id) == before


async def test_a_body_over_the_limit_is_a_json_413(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await leader.request(
        "POST",
        memberships_path(task_id),
        csrf=True,
        content=b" " * (2 * 1024 * 1024 + 1),
        headers={"Content-Type": "application/json"},
    )

    assert_status(response, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
