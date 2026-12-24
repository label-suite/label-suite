"""What disabling or removing a member would leave behind (spec task-members "確認視窗的數字
在確認之前不寫入"; api-contract §getTaskMembershipImpact; design D8).

The two shortfall flags follow the minimum annotators and the effective roster; the work
numbers come from ``workload.TASK_WORKLOAD``, the same source as the member list and the
review assignment block, so replacing it moves all three together. Nothing is written.
"""

import uuid
from collections.abc import Collection, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.service import workload
from app.modules.task.service.workload import OpenWork, ReviewPools
from tests.support.annotation_work import add_record, add_run, add_slot
from tests.support.browser import Browser
from tests.support.publications import close_account
from tests.support.task_members import add_member, impact_path, overview
from tests.support.task_settings import create_task, read_detail

pytestmark = pytest.mark.integration


async def _impact(browser: Browser, task_id: uuid.UUID, member: uuid.UUID) -> dict[str, Any]:
    response = await browser.request("GET", impact_path(task_id, member))
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_the_annotator_shortfall_follows_the_minimum(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 人數不足時停用要加註警告."""
    leader, task_id = await create_task(client, account_db)
    first = await add_member(account_db, task_id, "Ann")
    await add_member(account_db, task_id, "Bob")
    before = await read_detail(leader, task_id)

    short = await _impact(leader, task_id, first.id)
    await add_member(account_db, task_id, "Cid")
    enough = await _impact(leader, task_id, first.id)

    assert short == {
        "openAnnotations": 0,
        "pendingReviews": 0,
        "annotatorShortfall": True,
        "reviewerShortfall": False,
    }
    assert enough["annotatorShortfall"] is False
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]


async def _roster(db: AsyncSession, task_id: uuid.UUID, *entries: tuple[uuid.UUID, bool]) -> None:
    for order, (membership_id, arbiter) in enumerate(entries):
        db.add(
            TaskReviewerRosterMember(
                task_id=task_id,
                reviewer_membership_id=membership_id,
                can_arbitrate=arbiter,
                sort_order=order,
            )
        )
    await db.commit()


async def test_the_reviewer_shortfall_follows_the_plain_reviewers_on_the_roster(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 停用審核員會移出名冊 (the warning)."""
    leader, task_id = await create_task(client, account_db)
    plain = await add_member(account_db, task_id, "Ann", "reviewer")
    arbiter = await add_member(account_db, task_id, "Bob", "reviewer")
    off_roster = await add_member(account_db, task_id, "Cid", "reviewer")
    await _roster(account_db, task_id, (plain.id, False), (arbiter.id, True))

    assert (await _impact(leader, task_id, plain.id))["reviewerShortfall"] is True
    assert (await _impact(leader, task_id, arbiter.id))["reviewerShortfall"] is False
    assert (await _impact(leader, task_id, off_roster.id))["reviewerShortfall"] is False


async def test_who_can_take_over_needs_an_account_that_can_be_used(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 平台帳號停用的人不算能接手的人; the answer does not say whose account it is."""
    leader, task_id = await create_task(client, account_db)
    first = await add_member(account_db, task_id, "Ann", "reviewer")
    second = await add_member(account_db, task_id, "Bob", "reviewer")
    await _roster(account_db, task_id, (first.id, False), (second.id, False))
    before = await _impact(leader, task_id, first.id)

    await close_account(account_db, second.id)

    after = await _impact(leader, task_id, first.id)
    assert before["reviewerShortfall"] is False
    assert after == before | {"reviewerShortfall": True}


async def test_taking_off_somebody_who_cannot_review_still_warns_when_nobody_can(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己的帳號已停用又沒有別人時仍要警告."""
    leader, task_id = await create_task(client, account_db)
    first = await add_member(account_db, task_id, "Ann", "reviewer", is_active=False)
    await _roster(account_db, task_id, (first.id, False))
    alone = await _impact(leader, task_id, first.id)

    third = await add_member(account_db, task_id, "Cid", "reviewer")
    account_db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=third.id, can_arbitrate=False, sort_order=1
        )
    )
    await account_db.commit()

    assert alone["reviewerShortfall"] is True
    assert (await _impact(leader, task_id, first.id))["reviewerShortfall"] is False


class SomeWork:
    """A workload source with work recorded, standing in for the later tables."""

    async def open_work(
        self, db: Any, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, OpenWork]:
        return dict.fromkeys(membership_ids, OpenWork(3, 2, 5))

    async def review_pools(self, db: Any, task_id: uuid.UUID) -> ReviewPools:
        return ReviewPools(4, 1, 6)


async def test_every_number_comes_from_the_one_workload_source(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The source half of S186: the list, the assignments and the dialog agree."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    # nosemgrep: label-suite-test-self-mock-object -- T4 the workload seam, design D8
    monkeypatch.setattr(workload, "TASK_WORKLOAD", SomeWork())

    data = await overview(leader, task_id)
    impact = await _impact(leader, task_id, reviewer.id)

    row = data["members"]["items"][1]
    assert row["reviewLoad"] == {"assigned": 7, "pending": 2, "completed": 5}
    assigned = data["reviewAssignments"]
    assert (assigned["unassignedReviews"], assigned["disputesPending"]) == (4, 1)
    assert assigned["exceptionsPending"] == 6
    assert assigned["reviewers"][0]["assigned"] == 7
    assert (impact["openAnnotations"], impact["pendingReviews"]) == (3, 2)


async def test_the_open_annotations_of_the_dialog_read_the_recorded_work(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 確認視窗的未送出作業數讀真實資料."""
    leader, task_id = await create_task(client, account_db)
    annotator = await add_member(account_db, task_id, "Ann")
    reviewer = await add_member(account_db, task_id, "Rex", "reviewer")
    run = await add_run(account_db, task_id)
    submitted = await add_slot(account_db, run, annotator.id)
    await add_record(account_db, run, submitted, annotator.id, "submitted")
    drafted = await add_slot(account_db, run, annotator.id)
    await add_record(account_db, run, drafted, annotator.id)
    await add_slot(account_db, run, annotator.id)
    await add_slot(account_db, run, None)

    of_annotator = await _impact(leader, task_id, annotator.id)
    of_reviewer = await _impact(leader, task_id, reviewer.id)

    assert (
        set(of_annotator)
        == set(of_reviewer)
        == {
            "openAnnotations",
            "pendingReviews",
            "annotatorShortfall",
            "reviewerShortfall",
        }
    )
    assert (of_annotator["openAnnotations"], of_annotator["pendingReviews"]) == (2, 0)
    assert (of_reviewer["openAnnotations"], of_reviewer["pendingReviews"]) == (0, 0)


async def test_the_slots_of_a_closed_cycle_are_not_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已關閉週期的作業不受停用影響 (the count before disabling)."""
    leader, task_id = await create_task(client, account_db)
    annotator = await add_member(account_db, task_id, "Ann")
    closed = await add_run(account_db, task_id, closed=True)
    old = await add_slot(account_db, closed, annotator.id)
    await add_record(account_db, closed, old, annotator.id)
    await add_slot(account_db, closed, annotator.id)
    current = await add_run(account_db, task_id)
    await add_slot(account_db, current, annotator.id)

    assert (await _impact(leader, task_id, annotator.id))["openAnnotations"] == 1
