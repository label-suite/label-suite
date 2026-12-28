"""Reading the member management tab in one call (spec task-members "讀取成員管理一次回成員
清單、審核指派與邀請可用與否"; api-contract §getTaskMemberOverview).

The list holds the memberships that are not removed and the pending invitations, project
leaders first and the rest by when they joined. The review assignment counts
come from the same reading source as the member list (``test_review_workload``).
"""

from datetime import datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import TaskReviewerRosterMember
from tests.support.annotation_work import add_run, add_slot
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    MEMBER_KEYS,
    OVERVIEW_KEYS,
    add_invitation,
    add_member,
    overview,
    overview_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration


async def test_the_overview_has_exactly_the_contract_keys(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    account_db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=reviewer.id, can_arbitrate=True, sort_order=0
        )
    )
    await account_db.commit()

    response = await leader.request("GET", overview_path(task_id))

    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.headers["Content-Language"] == "en"
    data = response.json()["data"]
    assert set(data) == OVERVIEW_KEYS
    assert set(data["members"]) == {"items", "total", "limit", "offset", "hasMore"}
    assert all(set(item) == MEMBER_KEYS for item in data["members"]["items"])
    assert data["reviewAssignments"] == {
        "unassignedReviews": 0,
        "reviewers": [
            {
                "membershipId": str(reviewer.id),
                "name": "Ann",
                "deletedCode": None,
                "assigned": 0,
                "pending": 0,
                "completed": 0,
                "arbiter": True,
            }
        ],
        "disputesPending": 0,
        "exceptionsPending": 0,
    }
    assert (data["invitationAvailable"], data["searchMinLength"], data["searchLimit"]) == (
        False,
        2,
        20,
    )


async def test_leaders_come_first_then_by_join_time_with_invitations(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 成員清單欄位."""
    leader, task_id = await create_task(client, account_db)
    now = utc_now()
    annotator = await add_member(account_db, task_id, "Ann", created_at=now - timedelta(hours=3))
    reviewer = await add_member(
        account_db, task_id, "Bob", "reviewer", created_at=now - timedelta(hours=2)
    )
    disabled = await add_member(
        account_db, task_id, "Cid", "annotator", "disabled", created_at=now - timedelta(hours=1)
    )
    await add_member(account_db, task_id, "Dee", "annotator", "removed")
    invitation = await add_invitation(
        account_db,
        task_id,
        "new.one@example.com",
        "annotator",
        await user_id_of(account_db, "leader@example.com"),
    )

    items = (await overview(leader, task_id))["members"]["items"]

    assert [item["kind"] for item in items] == ["membership"] * 4 + ["invitation"]
    first = items[0]
    assert (first["taskRole"], first["status"], first["name"], first["email"]) == (
        "project_leader",
        "active",
        "王小明",
        "leader@example.com",
    )
    assert first["lastActiveLeader"] is True and first["reviewLoad"] is None
    assert [item["id"] for item in items[1:4]] == [
        str(annotator.id),
        str(reviewer.id),
        str(disabled.id),
    ]
    assert items[2]["reviewLoad"] == {"assigned": 0, "pending": 0, "completed": 0}
    assert items[1]["reviewLoad"] is None and items[3]["status"] == "disabled"
    assert items[4] == {
        "kind": "invitation",
        "id": str(invitation.id),
        "name": None,
        "deletedCode": None,
        "email": "new.one@example.com",
        "taskRole": "annotator",
        "status": "invited",
        "reviewLoad": None,
        "joinedAt": items[4]["joinedAt"],
        "lastActivityAt": None,
        "lastActiveLeader": False,
    }
    assert items[4]["joinedAt"].endswith("Z")


async def test_a_second_active_leader_clears_the_last_leader_flag(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    await add_member(account_db, task_id, "Zed", "project_leader")

    items = (await overview(leader, task_id))["members"]["items"]

    assert [item["lastActiveLeader"] for item in items] == [False, False]


async def test_a_deleted_account_is_named_by_its_code_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    await add_member(
        account_db, task_id, "Gone", anonymized=True, deleted_code="ABC234", is_active=False
    )

    gone = (await overview(leader, task_id))["members"]["items"][1]

    assert (gone["name"], gone["email"], gone["deletedCode"]) == (None, None, "ABC234")


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}])
async def test_a_page_outside_its_range_is_a_validation_failure(
    client: httpx.AsyncClient, account_db: AsyncSession, params: dict[str, int]
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await leader.request("GET", overview_path(task_id), params=params)

    assert_status(response, 422, "VALIDATION_FAILED")


async def test_pages_are_stable_and_an_offset_past_the_end_is_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The member half of S55 and S71: the page's rows and the real total."""
    leader, task_id = await create_task(client, account_db)
    now = utc_now()
    for index in range(4):
        await add_member(
            account_db, task_id, f"M{index}", created_at=now + timedelta(minutes=index)
        )

    first = await overview(leader, task_id, limit=2, offset=0)
    second = await overview(leader, task_id, limit=2, offset=2)
    past = await overview(leader, task_id, limit=2, offset=10)

    assert [i["name"] for i in first["members"]["items"]] == ["王小明", "M0"]
    assert [i["name"] for i in second["members"]["items"]] == ["M1", "M2"]
    assert (first["members"]["total"], first["members"]["hasMore"]) == (5, True)
    assert past["members"] == {"items": [], "total": 5, "limit": 2, "offset": 10, "hasMore": False}


async def test_the_invitation_entry_follows_the_mail_service(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有寄信服務時停用電子郵件邀請 (the configured half)."""
    leader, task_id = await create_task(mail_client, audit_db)

    assert (await overview(leader, task_id))["invitationAvailable"] is True


async def test_the_review_load_is_zero_before_anything_is_submitted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Open annotation work is no review yet; the numbers are in ``test_review_workload``."""
    leader, task_id = await create_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    annotator = await add_member(account_db, task_id, "Bob")
    account_db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=reviewer.id, can_arbitrate=False, sort_order=0
        )
    )
    await account_db.commit()
    run = await add_run(account_db, task_id)
    await add_slot(account_db, run, annotator.id)

    data = await overview(leader, task_id)

    row = next(item for item in data["members"]["items"] if item["id"] == str(reviewer.id))
    assert row["reviewLoad"] == {"assigned": 0, "pending": 0, "completed": 0}
    assigned = data["reviewAssignments"]
    assert (assigned["unassignedReviews"], assigned["disputesPending"]) == (0, 0)
    assert assigned["exceptionsPending"] == 0
    assert (assigned["reviewers"][0]["assigned"], assigned["reviewers"][0]["pending"]) == (0, 0)


async def test_an_expired_invitation_stays_in_the_list_and_in_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已過期的邀請仍在清單與總筆數裡."""
    leader, task_id = await create_task(client, account_db)
    now = utc_now()
    for index in range(3):
        await add_member(
            account_db, task_id, f"M{index}", created_at=now + timedelta(minutes=index)
        )
    invitation = await add_invitation(
        account_db,
        task_id,
        "late@example.com",
        "reviewer",
        await user_id_of(account_db, "leader@example.com"),
        sent_ago=timedelta(days=8),
    )

    pages = [
        (await overview(leader, task_id, limit=2, offset=offset))["members"] for offset in (0, 2, 4)
    ]

    assert [page["total"] for page in pages] == [5, 5, 5]
    rows = [row for page in pages for row in page["items"]]
    assert len({row["id"] for row in rows}) == len(rows) == 5
    (row,) = (row for row in rows if row["kind"] == "invitation")
    assert set(row) == MEMBER_KEYS
    assert (row["id"], row["name"]) == (str(invitation.id), None)
    assert (row["status"], row["email"]) == ("invitation_expired", "late@example.com")
    assert datetime.fromisoformat(row["joinedAt"]) - (now - timedelta(days=8)) < timedelta(
        minutes=1
    )


async def test_the_deadline_counts_from_the_last_time_the_invitation_was_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 規則實施前寄出的邀請從原本的時間算, and one that was sent again since."""
    leader, task_id = await create_task(client, account_db)
    inviter = await user_id_of(account_db, "leader@example.com")
    sent = {}
    for name, days in (("three", 3), ("eight", 8), ("again", 20)):
        sent[name] = await add_invitation(
            account_db,
            task_id,
            f"{name}@example.com",
            "annotator",
            inviter,
            sent_ago=timedelta(days=days),
        )
    sent["again"].resent_at = utc_now() - timedelta(days=6)
    await account_db.commit()

    items = (await overview(leader, task_id))["members"]["items"]

    rows = {row["email"].split("@")[0]: row for row in items if row["kind"] == "invitation"}
    assert {name: row["status"] for name, row in rows.items()} == {
        "three": "invited",
        "eight": "invitation_expired",
        "again": "invited",
    }
    for name, row in rows.items():
        joined = datetime.fromisoformat(row["joinedAt"])
        assert abs(joined - sent[name].created_at) < timedelta(milliseconds=1)
