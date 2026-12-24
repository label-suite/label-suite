"""What disabling or removing an annotator does to their work (spec task-members
"停用與移除在同一個動作裡交給作業與審核的後續處理"; submission-tables design D4, D5; Q7).

Through the real member endpoints: in a cycle that is not closed, a submitted slot keeps
its assignee, every other slot goes back to unassigned and the annotator's drafts are
abandoned with their author kept, in the member change's transaction. Enabling takes
nothing back; a closed cycle, another role's membership and a refused request change
nothing. The work is written straight to the database (design D10).
"""

import uuid
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import TaskAnnotationAssignment, TaskMembership
from app.modules.task.service import member_lapse
from app.modules.task.service.annotation_work import AnnotatorWorkRelease
from app.modules.task.service.member_lapse import MembershipLapse
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_work import (
    WHEN,
    WorkRun,
    add_record,
    add_run,
    add_slot,
    made_up,
    record,
    slot,
)
from tests.support.browser import Browser
from tests.support.task_authz import assert_status, sign_in_member
from tests.support.task_members import (
    add_member,
    impact_path,
    json_request,
    membership_path,
    overview,
    status_path,
)
from tests.support.task_settings import create_task, read_detail

pytestmark = pytest.mark.integration


@dataclass(frozen=True)
class Member:
    """A membership's ids, kept apart from the ORM row a rollback expires."""

    id: uuid.UUID
    user_id: uuid.UUID


async def _member(
    db: AsyncSession, task_id: uuid.UUID, name: str, role: TaskRole = "annotator"
) -> Member:
    row = await add_member(db, task_id, name, role)
    assert row.user_id is not None
    return Member(row.id, row.user_id)


class Counting:
    """Passes each lapse on to the real handler and counts the calls."""

    def __init__(self) -> None:
        self.lapses: list[MembershipLapse] = []
        self._inner = AnnotatorWorkRelease()

    async def release(self, db: Any, lapse: MembershipLapse) -> None:
        self.lapses.append(lapse)
        await self._inner.release(db, lapse)


class Failing:
    """A later handler that fails; first it notes the slots' assignees it can see.

    It runs in the member change's transaction after the annotator side, so what it sees
    is what the annotator side wrote before the rollback.
    """

    def __init__(self, slots: tuple[uuid.UUID, ...]) -> None:
        self.slots = slots
        self.seen: list[uuid.UUID | None] = []

    async def release(self, db: AsyncSession, lapse: MembershipLapse) -> None:
        for slot_id in self.slots:
            self.seen.append(
                await db.scalar(
                    select(TaskAnnotationAssignment.assignee_membership_id).where(
                        TaskAnnotationAssignment.id == slot_id
                    )
                )
            )
        raise RuntimeError("hand-off failed")


class Work:
    """Annotator A's three slots of S179 in an open cycle.

    Slot 1 has a submitted record, slot 2 A's draft and slot 3 no record.
    """

    def __init__(
        self,
        run: WorkRun,
        slots: tuple[uuid.UUID, uuid.UUID, uuid.UUID],
        submitted: uuid.UUID,
        draft: uuid.UUID,
    ) -> None:
        self.run = run
        self.slots = slots
        self.submitted = submitted
        self.draft = draft


async def _three_slots(db: AsyncSession, task_id: uuid.UUID, member: uuid.UUID) -> Work:
    run = await add_run(db, task_id)
    first = await add_slot(db, run, member)
    submitted = await add_record(db, run, first, member, "submitted", answer="final")
    second = await add_slot(db, run, member)
    draft = await add_record(db, run, second, member, answer="half done")
    third = await add_slot(db, run, member)
    return Work(run, (first, second, third), submitted, draft)


async def _open_annotations(browser: Browser, task_id: uuid.UUID, member: uuid.UUID) -> int:
    response = await browser.request("GET", impact_path(task_id, member))
    assert response.status_code == 200, response.text
    return int(response.json()["data"]["openAnnotations"])


async def _changed_at(db: AsyncSession, membership_id: uuid.UUID) -> Any:
    await db.rollback()
    return await db.scalar(
        select(TaskMembership.updated_at).where(TaskMembership.id == membership_id)
    )


async def _status(db: AsyncSession, membership_id: uuid.UUID) -> str | None:
    await db.rollback()
    return await db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == membership_id)
    )


async def _slot_changed_at(db: AsyncSession, slot_id: uuid.UUID) -> Any:
    await db.rollback()
    return await db.scalar(
        select(TaskAnnotationAssignment.updated_at).where(TaskAnnotationAssignment.id == slot_id)
    )


async def _assert_released(db: AsyncSession, work: Work, member: uuid.UUID) -> None:
    """Slot 1 and its submission are kept; slots 2 and 3 are unassigned; the draft abandoned."""
    first, second, third = work.slots
    assert await slot(db, first) == member
    kept = await record(db, work.submitted)
    assert (kept.status, kept.submitted_at, kept.author_membership_id) == (
        "submitted",
        WHEN,
        member,
    )
    assert await slot(db, second) is None
    assert await slot(db, third) is None
    abandoned = await record(db, work.draft)
    assert (abandoned.status, abandoned.author_membership_id) == ("abandoned", member)
    assert abandoned.answer_payload == made_up("half done")


async def test_disabling_an_annotator_keeps_the_submitted_and_releases_the_rest(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """[03-03-S179] Scenario: 停用標記員保留已提交、退回未提交."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    work = await _three_slots(account_db, task_id, member.id)
    counting = Counting()
    # nosemgrep: label-suite-test-self-mock-object -- T4 count the hand-off, design D4
    monkeypatch.setattr(member_lapse, "MEMBERSHIP_LAPSE_HANDLERS", (counting,))

    response = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "disabled"}
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "disabled"
    assert [(lapse.membership_id, lapse.kind) for lapse in counting.lapses] == [
        (member.id, "disabled")
    ]
    await _assert_released(account_db, work, member.id)
    now = await _changed_at(account_db, member.id)
    assert (await record(account_db, work.draft)).abandoned_at == now
    assert await _slot_changed_at(account_db, work.slots[1]) == now
    assert await _slot_changed_at(account_db, work.slots[0]) == WHEN
    items = (await overview(leader, task_id))["members"]["items"]
    row = next(item for item in items if item["id"] == str(member.id))
    assert row["status"] == "disabled"
    active_annotators = [
        item["id"]
        for item in items
        if item["taskRole"] == "annotator" and item["status"] == "active"
    ]
    assert str(member.id) not in active_annotators
    assert await _open_annotations(leader, task_id, member.id) == 0


async def test_removing_an_annotator_has_the_same_work_outcome_as_disabling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 移除標記員的作業後果與停用相同."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    work = await _three_slots(account_db, task_id, member.id)

    response = await json_request(leader, "DELETE", membership_path(task_id, member.id))

    assert response.status_code == 204, response.text
    assert await _status(account_db, member.id) == "removed"
    await _assert_released(account_db, work, member.id)


async def test_enabling_again_takes_no_work_back(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """[03-03-S181] Scenario: 重新啟用不會自動取回作業."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    work = await _three_slots(account_db, task_id, member.id)
    disabled = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "disabled"}
    )
    assert disabled.status_code == 200, disabled.text
    counting = Counting()
    # nosemgrep: label-suite-test-self-mock-object -- T4 count the hand-off, design D4
    monkeypatch.setattr(member_lapse, "MEMBERSHIP_LAPSE_HANDLERS", (counting,))

    response = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "active"}
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "active"
    assert counting.lapses == []
    await _assert_released(account_db, work, member.id)
    assert await _open_annotations(leader, task_id, member.id) == 0


async def test_the_work_of_a_closed_cycle_is_not_touched_by_disabling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已關閉週期的作業不受停用影響."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    closed = await add_run(account_db, task_id, closed=True)
    old_slot = await add_slot(account_db, closed, member.id)
    old_draft = await add_record(account_db, closed, old_slot, member.id)
    current = await add_run(account_db, task_id)
    new_slot = await add_slot(account_db, current, member.id)
    before = await _open_annotations(leader, task_id, member.id)

    response = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "disabled"}
    )

    assert response.status_code == 200, response.text
    assert before == 1
    assert await slot(account_db, old_slot) == member.id
    kept = await record(account_db, old_draft)
    assert (kept.status, kept.abandoned_at) == ("saved", None)
    assert await slot(account_db, new_slot) is None


async def test_disabling_the_reviewer_row_leaves_the_same_persons_annotation_work(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 停用審核員那一列不動他的標記作業."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await _member(account_db, task_id, "Uma", "reviewer")
    annotator = (await add_membership(account_db, task_id=task_id, user_id=reviewer.user_id)).id
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, annotator)
    draft = await add_record(account_db, run, slot_id, annotator)

    response = await json_request(
        leader, "PUT", status_path(task_id, reviewer.id), {"status": "disabled"}
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "disabled"
    assert await _status(account_db, annotator) == "active"
    assert await slot(account_db, slot_id) == annotator
    assert (await record(account_db, draft)).status == "saved"
    assert await _open_annotations(leader, task_id, annotator) == 1


async def test_refused_disabling_and_removing_change_no_work(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 被拒的停用與移除不動任何作業."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, member.id)
    draft = await add_record(account_db, run, slot_id, member.id)
    reviewer = await sign_in_member(client, account_db, "rex@example.com", task_id, "reviewer")
    creator = await add_user(account_db, email="other@example.com", plain=None)
    other_task = await add_task(account_db, created_by=creator.id, name="Other")
    stranger = (await add_membership(account_db, task_id=other_task.id, user_id=creator.id)).id
    body = {"status": "disabled"}

    responses = [
        await json_request(Browser(client), "PUT", status_path(task_id, member.id), body),
        await json_request(reviewer, "PUT", status_path(task_id, member.id), body),
        await json_request(leader, "PUT", status_path(task_id, stranger), body),
        await json_request(reviewer, "DELETE", membership_path(task_id, member.id)),
    ]

    assert_status(responses[0], 401, "AUTH_REQUIRED")
    assert_status(responses[1], 403, "PERMISSION_DENIED")
    assert_status(responses[2], 404, "NOT_FOUND")
    assert_status(responses[3], 403, "PERMISSION_DENIED")
    assert await _status(account_db, member.id) == "active"
    assert await _status(account_db, stranger) == "active"
    assert await slot(account_db, slot_id) == member.id
    assert (await record(account_db, draft)).status == "saved"


async def test_a_failing_later_handler_undoes_the_released_work(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 後續處理失敗時停用不生效."""
    leader, task_id = await create_task(client, account_db)
    member = await _member(account_db, task_id, "Ann")
    work = await _three_slots(account_db, task_id, member.id)
    before = await read_detail(leader, task_id)
    failing = Failing(work.slots)
    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D4
    monkeypatch.setattr(
        member_lapse, "MEMBERSHIP_LAPSE_HANDLERS", (AnnotatorWorkRelease(), failing)
    )

    response = await json_request(
        leader, "PUT", status_path(task_id, member.id), {"status": "disabled"}
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert failing.seen == [member.id, None, None]
    assert await _status(account_db, member.id) == "active"
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]
    assert [await slot(account_db, slot_id) for slot_id in work.slots] == [member.id] * 3
    draft = await record(account_db, work.draft)
    assert (draft.status, draft.abandoned_at) == ("saved", None)
    assert await _slot_changed_at(account_db, work.slots[1]) == WHEN
