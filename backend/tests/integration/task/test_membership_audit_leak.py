"""The five audited changes keep the member's name and Email out of the records and the logs
(spec task-members "成員事件不含個資與作業內容"; design D1).

The two endpoints that answer with the changed member's row name that member there, as they did
before; the test takes those two fields out and looks at everything else.
"""

import logging
import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.invitations import ACCEPTED
from tests.support.member_audit import audit_events
from tests.support.task_list import delete_task, sign_in, user_id_of
from tests.support.task_members import (
    MEMBER_KEYS,
    add_invitation,
    json_request,
    membership_path,
    memberships_path,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

ADDED_EMAIL = "canary-added@example.com"
JOINED_EMAIL = "canary-joined@example.com"
CODE = "CANARY-invitation-code"


def _member_row(response: httpx.Response, email: str) -> str:
    """Return a member answer without the row's own name and Email; its keys are as before."""
    data = response.json()["data"]
    assert set(data) == MEMBER_KEYS
    assert data["email"] == email
    return str({key: value for key, value in data.items() if key not in ("name", "email")})


async def test_no_record_log_or_answer_carries_a_name_or_an_email(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """[03-03-S410] Scenario: 事件沒有姓名與 Email, for all five changes and the archive."""
    leader, task_id = await create_task(audit_client, audit_db)
    leader_id = await user_id_of(audit_db, "leader@example.com")
    draft = await add_task(audit_db, created_by=leader_id, name="CANARY-task")
    await add_membership(audit_db, task_id=draft.id, user_id=leader_id, task_role="project_leader")
    added_id = (await add_user(audit_db, email=ADDED_EMAIL, name="CANARY-Added")).id
    await add_invitation(audit_db, task_id, JOINED_EMAIL, "reviewer", leader_id, token=CODE)
    invitee = await sign_in(audit_client, audit_db, JOINED_EMAIL)
    caplog.clear()
    caplog.set_level(logging.DEBUG)

    joining = {"userId": str(added_id), "taskRole": "annotator"}
    added = await json_request(leader, "POST", memberships_path(task_id), joining)
    membership_id = uuid.UUID(added.json()["data"]["id"])
    status = status_path(task_id, membership_id)
    disabled = await json_request(leader, "PUT", status, {"status": "disabled"})
    enabled = await json_request(leader, "PUT", status, {"status": "active"})
    removed = await json_request(leader, "DELETE", membership_path(task_id, membership_id))
    accepted = await invitee.request(
        "POST", "/api/v1/task-invitation-acceptances", csrf=True, json={"token": CODE}
    )
    archived = await delete_task(leader, draft.id)

    logged = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "task-memberships" in logged
    assert [(r.status_code, r.content) for r in (removed, archived)] == [(204, b"")] * 2
    assert accepted.json()["data"] == ACCEPTED
    said = [_member_row(response, ADDED_EMAIL) for response in (added, disabled, enabled)]
    events = await audit_events(audit_db)
    assert [event.action for event in events] == [
        "member.added",
        "member.deactivated",
        "member.activated",
        "member.removed",
        "member.added",
        "task.archived",
    ]
    assert [event.pii_values for event in events] == [None] * 6
    rows = [str({c.name: getattr(e, c.name) for c in e.__table__.columns}) for e in events]
    for text in (*rows, *said, accepted.text, logged):
        assert "canary" not in text.lower()
        assert "leader@example.com" not in text
