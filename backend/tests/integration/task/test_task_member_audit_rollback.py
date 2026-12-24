"""A member change that cannot be recorded does not happen (spec task-members
"稽核事件寫不成時成員不變"; design D2, D3).

The audit log refuses the record, or the commit fails. Either way the request answers the
plain ``500``, and the membership, the released work, the settled invitation and the roster
are what they were. A write that changes no row under the task's lock is a fault as well.
"""

import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskMemberInvitation,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.repository import TaskMemberWriteRepository
from tests.factories.accounts import add_user
from tests.support.annotation_work import add_record, add_run, add_slot
from tests.support.browser import Browser
from tests.support.failing_writes import failing_commit
from tests.support.member_audit import audit_events, refusing_audit
from tests.support.profile import assert_error
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    membership_path,
    memberships_path,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

Request = tuple[str, str, dict[str, str] | None]
MESSAGES = {
    "zh-TW": "系統發生錯誤，請稍後再試",
    "en": "Something went wrong. Please try again later.",
}


def _commit_fails(app: FastAPI) -> AbstractContextManager[None]:
    return failing_commit(app.state.engine.sync_engine)


FAILURES = [
    pytest.param(refusing_audit, id="refused"),
    pytest.param(_commit_fails, id="commit"),
]


@dataclass(frozen=True)
class Team:
    """A task with everything a member change can touch.

    Attributes:
        leader: Its signed-in project leader.
        annotator: A member with a submitted item and two that are not.
        requests: One request per change: method, path and body.
    """

    leader: Browser
    annotator: uuid.UUID
    requests: dict[str, Request]


async def _team(client: httpx.AsyncClient, db: AsyncSession) -> Team:
    leader, task_id = await create_task(client, db)
    annotator = (await add_member(db, task_id, "CANARY-Ming")).id
    disabled = (await add_member(db, task_id, "CANARY-Mei", status="disabled")).id
    reviewer = (await add_member(db, task_id, "CANARY-Hua", "reviewer")).id
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=reviewer, can_arbitrate=True, sort_order=0
        )
    )
    await db.commit()
    run = await add_run(db, task_id)
    slots = [await add_slot(db, run, annotator) for _ in range(3)]
    await add_record(db, run, slots[0], annotator, "submitted")
    await add_record(db, run, slots[1], annotator)
    joining = (await add_user(db, email="canary-new@example.com", name="CANARY-New")).id
    inviter = await user_id_of(db, "leader@example.com")
    await add_invitation(db, task_id, "canary-new@example.com", "annotator", inviter)
    requests: dict[str, Request] = {
        "add": (
            "POST",
            memberships_path(task_id),
            {"userId": str(joining), "taskRole": "annotator"},
        ),
        "disable": ("PUT", status_path(task_id, annotator), {"status": "disabled"}),
        "enable": ("PUT", status_path(task_id, disabled), {"status": "active"}),
        "remove": ("DELETE", membership_path(task_id, annotator), None),
        "remove a reviewer": ("DELETE", membership_path(task_id, reviewer), None),
    }
    return Team(leader, annotator, requests)


async def _send(team: Team, change: str, locale: str = "en") -> httpx.Response:
    method, path, body = team.requests[change]
    extra: dict[str, Any] = {} if body is None else {"json": body}
    return await team.leader.request(
        method, path, csrf=True, headers={"Accept-Language": locale}, **extra
    )


async def _state(db: AsyncSession) -> list[list[tuple[Any, ...]]]:
    """Return every row a member change can write, as committed now."""
    await db.commit()
    slots = TaskAnnotationAssignment
    reads = (
        select(Task.id, Task.updated_at),
        select(TaskMembership.id, TaskMembership.membership_status, TaskMembership.updated_at),
        select(TaskMemberInvitation.id),
        select(TaskReviewerRosterMember.reviewer_membership_id),
        select(slots.id, slots.assignee_membership_id, slots.updated_at),
        select(AnnotationRecord.id, AnnotationRecord.status, AnnotationRecord.abandoned_at),
    )
    return [sorted(tuple(row) for row in (await db.execute(read)).all()) for read in reads]


@pytest.mark.parametrize("failure", FAILURES)
@pytest.mark.parametrize("change", ["add", "disable", "enable", "remove", "remove a reviewer"])
async def test_a_change_that_cannot_be_recorded_leaves_everything_as_it_was(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    change: str,
    failure: Callable[[FastAPI], AbstractContextManager[None]],
) -> None:
    """[03-03-S412] The plain ``500`` in both languages; the same change works afterwards."""
    team = await _team(audit_client, audit_db)
    before = await _state(audit_db)

    with failure(app):
        answers = {locale: await _send(team, change, locale) for locale in MESSAGES}

    for locale, response in answers.items():
        assert assert_error(response, 500, "INTERNAL_ERROR")["message"] == MESSAGES[locale]
        assert "canary" not in response.text.lower() and "member." not in response.text
    assert await _state(audit_db) == before
    assert await audit_events(audit_db) == []
    assert (await _send(team, change)).is_success
    assert len(await audit_events(audit_db)) == 1


@pytest.mark.parametrize(
    ("change", "write"), [("disable", "set_status"), ("remove", "mark_removed")]
)
async def test_a_write_that_changed_no_row_is_a_fault(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
    write: str,
) -> None:
    """[03-03-S412] Design D3: it cannot happen under the task's lock, so it is not passed over."""
    team = await _team(audit_client, audit_db)
    before = await _state(audit_db)

    async def changes_no_row(*_: Any, **__: Any) -> bool:
        return False

    # nosemgrep: label-suite-test-self-mock-object -- T4 a fault the lock rules out, design D3
    monkeypatch.setattr(TaskMemberWriteRepository, write, changes_no_row)

    assert_error(await _send(team, change), 500, "INTERNAL_ERROR")

    assert await _state(audit_db) == before
    assert await audit_events(audit_db) == []
