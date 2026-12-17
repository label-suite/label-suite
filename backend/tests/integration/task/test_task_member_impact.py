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
from tests.support.browser import Browser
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
