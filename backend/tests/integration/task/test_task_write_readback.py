"""A member or section write whose read-back fails leaves nothing behind (design D3;
system-design §交易、並發與 session).

Every write reads back what it answers inside its own transaction and commits only after
that succeeded. A read-back that fails (here a stand-in raising a database error) answers
``500`` and leaves the task's revision, its members, its roster, its audit rows and its
invitations as they were.
"""

import uuid
from collections.abc import Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.models import (
    TaskMemberInvitation,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.repository import TaskInvitationRepository, TaskMembershipRepository
from app.modules.task.schemas import TaskSettingsDetailData
from app.modules.task.service import (
    TaskSectionUpdateService,
    TaskSettingsService,
    build_task_section_update_service,
    get_task_section_update_service,
)
from tests.support.resend import FakeResend
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    invitations_path,
    json_request,
    memberships_path,
    status_path,
)
from tests.support.task_settings import create_task, read_detail, roster_path, sampling_path, send

pytestmark = pytest.mark.integration


def _lost() -> OperationalError:
    return OperationalError("SELECT", {}, Exception("connection lost"))


async def _count(db: AsyncSession, model: Any, *where: Any) -> int:
    await db.rollback()
    return (await db.scalar(select(func.count()).select_from(model).where(*where))) or 0


class FailingReader(TaskSettingsService):
    """Fails the read-back of a section save, as a lost connection would."""

    async def detail(self, grant: AccessGrant) -> TaskSettingsDetailData:
        raise _lost()


@pytest.fixture
def failing_section_read(app: FastAPI) -> Iterator[None]:
    def build(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskSectionUpdateService:
        return build_task_section_update_service(db, reader=FailingReader(db))

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D3
    app.dependency_overrides[get_task_section_update_service] = build
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D3
    app.dependency_overrides.pop(get_task_section_update_service, None)


async def test_a_failed_roster_read_back_keeps_the_roster_and_revision(
    client: httpx.AsyncClient, account_db: AsyncSession, failing_section_read: None
) -> None:
    leader, task_id = await create_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    before = await read_detail(leader, task_id)

    response = await send(
        leader,
        "PUT",
        roster_path(task_id),
        {
            "revision": before["revision"],
            "reviewers": [{"membershipId": str(reviewer.id), "arbiter": False}],
        },
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert await read_detail(leader, task_id) == before
    assert await _count(account_db, TaskReviewerRosterMember) == 0


async def test_a_failed_sampling_read_back_keeps_the_values_and_writes_no_audit_row(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, failing_section_read: None
) -> None:
    leader, task_id = await create_task(audit_client, audit_db)
    before = await read_detail(leader, task_id)

    response = await send(
        leader,
        "PUT",
        sampling_path(task_id),
        {
            "revision": before["revision"],
            "samplingValue": 30,
            "minAnnotators": 3,
            "isolationEnabled": False,
            "confirmIsolationOff": True,
            "agreementThresholds": [],
        },
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert await read_detail(leader, task_id) == before
    changes = AuditEvent.action != "dataset_version.sealed"
    assert await _count(audit_db, AuditEvent, AuditEvent.task_id == task_id, changes) == 0


def _fail_find_member(monkeypatch: pytest.MonkeyPatch, from_call: int) -> None:
    """Make ``find_member`` fail from its ``from_call``-th call of the request on."""
    original = TaskMembershipRepository.find_member
    calls: list[int] = []

    async def find_member(self: Any, *args: Any, **kwargs: Any) -> Any:
        calls.append(1)
        if len(calls) >= from_call:
            raise _lost()
        return await original(self, *args, **kwargs)

    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D3
    monkeypatch.setattr(TaskMembershipRepository, "find_member", find_member)


async def test_a_failed_read_back_of_an_added_member_adds_no_one(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    leader, task_id = await create_task(client, account_db)
    ann = await add_member(account_db, task_id, "Ann", "reviewer")
    inviter = await user_id_of(account_db, "leader@example.com")
    await add_invitation(account_db, task_id, "ann@example.com", "annotator", inviter)
    before = await read_detail(leader, task_id)
    _fail_find_member(monkeypatch, 1)

    response = await json_request(
        leader,
        "POST",
        memberships_path(task_id),
        {"userId": str(ann.user_id), "taskRole": "annotator"},
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    monkeypatch.undo()
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]
    assert await _count(account_db, TaskMembership, TaskMembership.task_id == task_id) == 2
    assert await _count(account_db, TaskMemberInvitation) == 1


async def test_a_failed_read_back_of_a_status_change_keeps_the_status(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    member_id = member.id
    before = await read_detail(leader, task_id)
    _fail_find_member(monkeypatch, 2)

    response = await json_request(
        leader, "PUT", status_path(task_id, member_id), {"status": "disabled"}
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    monkeypatch.undo()
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]
    await account_db.rollback()
    status = await account_db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == member_id)
    )
    assert status == "active"


async def test_a_failed_read_back_of_a_sent_invitation_records_nothing(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    leader, task_id = await create_task(mail_client, audit_db)
    before = await read_detail(leader, task_id)

    async def lost(self: Any, task: uuid.UUID, invitation: uuid.UUID) -> Any:
        raise _lost()

    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D3
    monkeypatch.setattr(TaskInvitationRepository, "find", lost, raising=False)

    response = await json_request(
        leader,
        "POST",
        invitations_path(task_id),
        {"email": "new@example.com", "taskRole": "reviewer"},
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert len(resend.requests) == 1
    assert await _count(audit_db, TaskMemberInvitation) == 0
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]
