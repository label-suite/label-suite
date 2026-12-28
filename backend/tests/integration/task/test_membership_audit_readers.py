"""No screen reads the records of archiving and member changes (spec task-members
"成員異動的稽核沒有畫面"; design D5).

Three readers of the audit log exist: an account's changes, the role matrix's changes and a
task's last isolation change. Each has a record of its own here, so an answer that stayed the
same shows that the new records were left out and not that nothing was read.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder, AuditValue
from app.modules.account.repository import ACCOUNT_CHANGE_ACTIONS
from app.modules.admin.repository import MATRIX_AUDIT_ACTION
from app.modules.task.repository import ISOLATION_CHANGED
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.support.agreement import sampling_body
from tests.support.browser import Browser
from tests.support.member_audit import audit_events
from tests.support.task_list import delete_task, sign_in, user_id_of
from tests.support.task_members import json_request, memberships_path, overview_path, status_path
from tests.support.task_settings import create_task, detail_path, read_detail, sampling_path

pytestmark = pytest.mark.integration

NEW_ACTIONS = (
    "task.archived",
    "member.added",
    "member.deactivated",
    "member.activated",
    "member.removed",
)
MATRIX_CHANGES = "/api/v1/role-matrix-changes"


async def _data(browser: Browser, path: str) -> Any:
    response = await browser.request("GET", path)
    assert response.status_code == 200, response.text
    for action in NEW_ACTIONS:
        assert action not in response.text
    return response.json()["data"]


async def _seed_the_readers(db: AsyncSession, actor_id: uuid.UUID, member_id: uuid.UUID) -> None:
    """Write one record for each of the two administrator pages."""
    actor = AuditActor.user(actor_id, "super_admin")
    cell: AuditValue = {"role": "annotator", "key": "task.delete", "before": False, "after": True}
    for entry in (
        AuditEntry(
            action="user.role_changed",
            target_type="user",
            target_id=str(member_id),
            actor=actor,
            before={"role": "super_admin"},
            after={"role": "user"},
        ),
        AuditEntry(
            action=MATRIX_AUDIT_ACTION,
            target_type="role_permission_matrix",
            target_id="1",
            actor=actor,
            before={"version": 1},
            after={"version": 2},
            details={"cells": [cell]},
        ),
    ):
        AuditRecorder().record(db, entry)
    await db.commit()


async def test_no_page_shows_the_new_records(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S413] (1) the project leader's pages and (2) the administrator's two."""
    leader, task_id = await create_task(audit_client, audit_db)
    leader_id = await user_id_of(audit_db, "leader@example.com")
    draft = await add_task(audit_db, created_by=leader_id)
    member_id = (await add_user(audit_db, email="ming@example.com", name="Ming")).id
    admin = await sign_in(audit_client, audit_db, "admin@example.com", system_role="super_admin")
    await _seed_the_readers(audit_db, await user_id_of(audit_db, "admin@example.com"), member_id)
    body = sampling_body(
        await read_detail(leader, task_id), isolationEnabled=False, confirmIsolationOff=True
    )
    saved = await leader.request("PUT", sampling_path(task_id), csrf=True, json=body)
    assert saved.status_code == 200, saved.text
    account_changes = f"/api/v1/users/{member_id}/account-changes"
    shown = [await _data(admin, account_changes), await _data(admin, MATRIX_CHANGES)]
    assert [page["total"] for page in shown] == [1, 1]
    last_change = (await _data(leader, detail_path(task_id)))["sampling"]["isolationLastChange"]
    assert last_change is not None

    joining = {"userId": str(member_id), "taskRole": "annotator"}
    added = await json_request(leader, "POST", memberships_path(task_id), joining)
    membership_id = added.json()["data"]["id"]
    path = status_path(task_id, membership_id)
    disabled = await json_request(leader, "PUT", path, {"status": "disabled"})
    archived = await delete_task(admin, draft.id)

    assert [r.status_code for r in (added, disabled, archived)] == [201, 200, 204]
    actions = [event.action for event in await audit_events(audit_db)]
    assert actions[-3:] == ["member.added", "member.deactivated", "task.archived"]
    assert [await _data(admin, account_changes), await _data(admin, MATRIX_CHANGES)] == shown
    settings = await _data(leader, detail_path(task_id))
    assert settings["sampling"]["isolationLastChange"] == last_change
    detail = await _data(leader, f"/api/v1/tasks/{task_id}")
    assert membership_id not in str(settings) + str(detail)
    # The member list names the membership itself, but no record of it.
    await _data(leader, overview_path(task_id))


def test_no_reader_selects_a_new_action() -> None:
    """[03-03-S413] The actions the three readers of the audit log select."""
    selected = {*ACCOUNT_CHANGE_ACTIONS, MATRIX_AUDIT_ACTION, ISOLATION_CHANGED}

    assert selected.isdisjoint(NEW_ACTIONS)
