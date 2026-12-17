"""The hand-off point of a lapsed membership and the review roster (spec task-members
"停用或移除時在同一個交易呼叫交接點"; design D8; clarification Q6).

A registered handler is called once when a membership is disabled and once when it is
removed, never when it is enabled, inside the member change's transaction: a handler that
raises rolls the whole change back. The registry ships ``AnnotatorWorkRelease``; these
tests swap in their own handlers to watch the hand-off point itself, and
``test_annotator_work_release.py`` covers what the shipped one writes. A disabled
reviewer leaves the effective roster and comes back when enabled; a removed reviewer's
roster row is deleted, and joining again does not bring it back.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership, TaskReviewerRosterMember
from app.modules.task.service import member_lapse
from app.modules.task.service.member_lapse import MembershipLapse
from tests.support.task_authz import assert_status
from tests.support.task_members import (
    add_member,
    json_request,
    membership_path,
    memberships_path,
    status_path,
)
from tests.support.task_settings import create_task, read_detail

pytestmark = pytest.mark.integration


class Recorder:
    """A handler that records every lapse it is given."""

    def __init__(self) -> None:
        self.lapses: list[MembershipLapse] = []

    async def release(self, db: Any, lapse: MembershipLapse) -> None:
        self.lapses.append(lapse)


class Failing:
    """A handler that fails, as a broken hand-off would."""

    async def release(self, db: Any, lapse: MembershipLapse) -> None:
        raise RuntimeError("hand-off failed")


async def test_disabling_and_removing_call_the_handlers_and_enabling_does_not(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The handler half of S179 and S181."""
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    recorder = Recorder()
    # nosemgrep: label-suite-test-self-mock-object -- T4 the hand-off seam, design D8
    monkeypatch.setattr(member_lapse, "MEMBERSHIP_LAPSE_HANDLERS", (recorder,))

    await json_request(leader, "PUT", status_path(task_id, member.id), {"status": "disabled"})
    await json_request(leader, "PUT", status_path(task_id, member.id), {"status": "active"})
    await json_request(leader, "DELETE", membership_path(task_id, member.id))

    assert [(lapse.kind, lapse.membership_id) for lapse in recorder.lapses] == [
        ("disabled", member.id),
        ("removed", member.id),
    ]
    assert {(lapse.task_id, lapse.task_role) for lapse in recorder.lapses} == {
        (task_id, "annotator")
    }


async def test_a_failing_handler_rolls_the_whole_change_back(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    before = await read_detail(leader, task_id)
    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D8
    monkeypatch.setattr(member_lapse, "MEMBERSHIP_LAPSE_HANDLERS", (Failing(),))

    disabled = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "disabled"}
    )
    removed = await json_request(leader, "DELETE", membership_path(task_id, member.id))

    assert_status(disabled, 500, "INTERNAL_ERROR")
    assert_status(removed, 500, "INTERNAL_ERROR")
    await account_db.rollback()
    assert (
        await account_db.scalar(
            select(TaskMembership.membership_status).where(TaskMembership.id == member.id)
        )
    ) == "active"
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]


async def _on_roster(db: AsyncSession, task_id: uuid.UUID, membership_id: uuid.UUID) -> bool:
    await db.rollback()
    row = await db.scalar(
        select(TaskReviewerRosterMember).where(
            TaskReviewerRosterMember.task_id == task_id,
            TaskReviewerRosterMember.reviewer_membership_id == membership_id,
        )
    )
    return row is not None


async def test_the_roster_follows_disabling_enabling_and_removing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 停用審核員會移出名冊; 重新啟用審核員會恢復勾選 (the roster half)."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    account_db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=reviewer.id, can_arbitrate=False, sort_order=0
        )
    )
    await account_db.commit()

    await json_request(leader, "PUT", status_path(task_id, reviewer.id), {"status": "disabled"})
    disabled = (await read_detail(leader, task_id))["review"]
    await json_request(leader, "PUT", status_path(task_id, reviewer.id), {"status": "active"})
    enabled = (await read_detail(leader, task_id))["review"]
    await json_request(leader, "DELETE", membership_path(task_id, reviewer.id))
    removed_row = await _on_roster(account_db, task_id, reviewer.id)
    again = await json_request(
        leader,
        "POST",
        memberships_path(task_id),
        {"userId": str(reviewer.user_id), "taskRole": "reviewer"},
    )

    assert disabled == {"reviewerCount": 0, "arbiterCount": 0}
    assert enabled == {"reviewerCount": 1, "arbiterCount": 0}
    assert removed_row is False
    assert again.status_code == 201, again.text
    assert (await read_detail(leader, task_id))["review"]["reviewerCount"] == 0
