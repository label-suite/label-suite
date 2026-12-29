"""The order of the member list (spec task-members "成員清單依看得到的內容排序" and "讀取成員管理
一次回成員清單、審核指派與邀請可用與否"; member-list-sorting D1, D2).

The whole list is ordered before the page is cut out of it. What decides between rows alike is
tested case by case in ``tests/unit/task/test_member_list_order.py``; here is what needs the
database: names from the account module, loads from real review units, and the pages.
"""

import uuid
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import TaskMemberInvitation, TaskMembership
from tests.support.annotation_work import WorkRun, add_record
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.profile import set_user
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.review_units import give_unit, review_unit
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    MEMBER_SORTS,
    add_invitation,
    add_member,
    overview,
    overview_path,
)
from tests.support.task_settings import create_task
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

DAY = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


def _on(day: int) -> datetime:
    return DAY + timedelta(days=day)


async def _set_member(db: AsyncSession, membership_id: uuid.UUID, **values: Any) -> None:
    await db.execute(
        update(TaskMembership).where(TaskMembership.id == membership_id).values(**values)
    )
    await db.commit()


async def _invite(
    db: AsyncSession, task_id: uuid.UUID, email: str, role: Any, joined: datetime
) -> None:
    """Add an invitation that was first sent at ``joined`` and still counts."""
    inviter = await add_member(db, task_id, f"Inviter of {email}", status="removed", plain=None)
    invitation = await add_invitation(db, task_id, email, role, inviter.user_id)
    await db.execute(
        update(TaskMemberInvitation)
        .where(TaskMemberInvitation.id == invitation.id)
        .values(created_at=joined, resent_at=invitation.created_at)
    )
    await db.commit()


async def _hand_out(
    db: AsyncSession, task: ReadyTask, loads: Mapping[uuid.UUID, tuple[int, int]]
) -> None:
    """Give each reviewer that many pending and completed reviews of submitted annotations."""
    (annotator,) = task.annotators
    wanted = [
        (reviewer, place < pending)
        for reviewer, (pending, completed) in loads.items()
        for place in range(pending + completed)
    ]
    run = await add_trial_round(db, task.id, holders=[annotator] * len(wanted))
    work = WorkRun(task.id, run.cycle_id, run.run_id)
    for slot, (reviewer, is_pending) in zip(run.slots, wanted, strict=True):
        await add_record(db, work, slot, annotator, "submitted")
        if is_pending:
            await give_unit(db, slot, reviewer)
        else:
            await review_unit(db, slot, reviewer, settled=True)


async def _reviewed_task(client: httpx.AsyncClient, db: AsyncSession) -> ReadyTask:
    """Return a task in its dry run with its leader and one annotator, who joined on ``DAY``."""
    task = await add_ready_task(
        client, db, annotators=1, reviewers=0, arbiters=0, status="dry_run_in_progress"
    )
    await _set_member(db, task.annotators[0], created_at=DAY)
    return task


def _names(data: dict[str, Any]) -> list[str]:
    """Return what the name column shows, in order."""
    return [
        row["deletedCode"] or (row["email"] if row["kind"] == "invitation" else row["name"])
        for row in data["members"]["items"]
    ]


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_project_leaders_stay_on_top(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str
) -> None:
    """[03-03-S472] 專案負責人固定在最前面, in both languages alike."""
    leader, task_id = await create_task(client, account_db)
    await set_user(account_db, await user_id_of(account_db, "leader@example.com"), name="陳艾美")
    await add_member(account_db, task_id, "王柏翰", email="w@example.com", plain=None)
    await add_member(account_db, task_id, "丁語彤", email="t@example.com", plain=None)

    names = {}
    for sort in ("name.asc", "name.desc"):
        response = await leader.request(
            "GET",
            overview_path(task_id),
            params={"sort": sort},
            headers={"Accept-Language": locale},
        )
        assert response.status_code == 200, response.text
        names[sort] = _names(response.json()["data"])

    assert names == {
        "name.asc": ["陳艾美", "丁語彤", "王柏翰"],
        "name.desc": ["陳艾美", "王柏翰", "丁語彤"],
    }


async def test_the_load_is_ordered_by_what_is_pending(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S474] 審核負荷依待審筆數排序."""
    db, loads = account_db, {"甲": (12, 28), "乙": (5, 33), "丙": (6, 0)}
    task = await _reviewed_task(client, db)
    reviewers = {
        name: (await add_member(db, task.id, name, "reviewer", plain=None)).id for name in loads
    }
    await _hand_out(db, task, {reviewers[name]: load for name, load in loads.items()})
    await _invite(db, task.id, "invited@example.com", "reviewer", _on(1))

    most = await overview(task.leader, task.id, sort="review_load.desc")
    least = await overview(task.leader, task.id, sort="review_load.asc")

    shown = {
        row["name"]: (row["reviewLoad"]["assigned"], row["reviewLoad"]["pending"])
        for row in most["members"]["items"]
        if row["reviewLoad"] is not None
    }
    assert shown == {"甲": (40, 12), "乙": (38, 5), "丙": (6, 6)}
    assert _names(most)[1:] == ["甲", "丙", "乙", "王小明", "invited@example.com"]
    assert _names(least)[1:] == ["乙", "丙", "甲", "王小明", "invited@example.com"]


async def test_reviewers_with_the_same_load_are_on_one_page_each(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S483] 數值相同的成員換頁不重複也不漏掉."""
    db = account_db
    task = await _reviewed_task(client, db)
    reviewers = [
        (await add_member(db, task.id, f"R{number:02}", "reviewer", plain=None)).id
        for number in range(24)
    ]
    await _hand_out(db, task, {reviewer: (3, 0) for reviewer in reviewers})
    await _set_member(db, task.annotators[0], membership_status="removed")

    first, second = [
        (await overview(task.leader, task.id, sort="review_load.desc", limit=20, offset=offset))[
            "members"
        ]
        for offset in (0, 20)
    ]

    rows = [*first["items"], *second["items"]]
    assert (len(first["items"]), len(second["items"]), first["total"]) == (20, 5, 25)
    assert rows[0]["taskRole"] == "project_leader"
    assert {row["id"] for row in rows[1:]} == {str(reviewer) for reviewer in reviewers}
    assert {row["reviewLoad"]["pending"] for row in rows[1:]} == {3}


async def test_members_without_a_value_come_last(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S475] 沒有值的成員排最後. The first two to join are the ones without a value."""
    db = account_db
    leader, task_id = await create_task(client, db)
    people: tuple[tuple[str, int | None, dict[str, Any]], ...] = (
        ("Mia", None, {}),
        ("Gone", 2, {"anonymized": True, "deleted_code": "ABC234", "is_active": False}),
        ("Ann", 1, {}),
        ("Zoe", 3, {}),
    )
    for day, (name, active, account) in enumerate(people):
        member = await add_member(db, task_id, name, created_at=_on(day), plain=None, **account)
        if active is not None:
            await _set_member(db, member.id, last_activity_at=_on(active))

    names = {
        sort: _names(await overview(leader, task_id, sort=sort))[1:]
        for sort in ("last_active.desc", "last_active.asc", "name.asc", "name.desc")
    }

    assert names == {
        "last_active.desc": ["Zoe", "ABC234", "Ann", "Mia"],
        "last_active.asc": ["Ann", "ABC234", "Zoe", "Mia"],
        "name.asc": ["Ann", "Mia", "Zoe", "ABC234"],
        "name.desc": ["Zoe", "Mia", "Ann", "ABC234"],
    }


ORDERS = {
    "name.asc": ["嚴", "龔", "amy@example.com", "Bob", "丁", "陳"],
    "name.desc": ["龔", "嚴", "陳", "丁", "Bob", "amy@example.com"],
    "review_load.asc": ["嚴", "龔", "丁", "Bob", "amy@example.com", "陳"],
    "review_load.desc": ["嚴", "龔", "Bob", "丁", "amy@example.com", "陳"],
    "joined_at.asc": ["嚴", "龔", "Bob", "amy@example.com", "丁", "陳"],
    "joined_at.desc": ["龔", "嚴", "陳", "丁", "amy@example.com", "Bob"],
    "last_active.asc": ["嚴", "龔", "丁", "陳", "Bob", "amy@example.com"],
    "last_active.desc": ["嚴", "龔", "Bob", "陳", "丁", "amy@example.com"],
}
"""Two leaders, who joined after everyone and were never active, and four others."""


async def _mixed_task(client: httpx.AsyncClient, db: AsyncSession) -> ReadyTask:
    """Write the people of ``ORDERS``."""
    task = await _reviewed_task(client, db)
    people: tuple[tuple[str, Any, int, int | None], ...] = (
        ("龔", "project_leader", 9, None),
        ("嚴", "project_leader", 8, None),
        ("Bob", "reviewer", 1, 3),
        ("丁", "reviewer", 3, 1),
        ("陳", "annotator", 4, 2),
    )
    members = {}
    for name, role, joined, active in people:
        member = await add_member(
            db,
            task.id,
            name,
            role,
            email=f"p{joined}@example.com",
            created_at=_on(joined),
            plain=None,
        )
        members[name] = member.id
        if active is not None:
            await _set_member(db, member.id, last_activity_at=_on(active))
    await _invite(db, task.id, "amy@example.com", "annotator", _on(2))
    await _hand_out(db, task, {members["Bob"]: (5, 0), members["丁"]: (2, 4)})
    await _set_member(db, task.annotators[0], membership_status="removed")
    return task


def _without_the_caller(data: dict[str, Any]) -> list[str]:
    """Return the names without the signed-in leader, who is called 王小明."""
    return [name for name in _names(data) if name != "王小明"]


async def test_each_column_is_ordered_in_both_directions(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await _mixed_task(client, account_db)

    answers = {sort: await overview(task.leader, task.id, sort=sort) for sort in MEMBER_SORTS}

    assert {sort: _without_the_caller(data) for sort, data in answers.items()} == ORDERS
    assignments = answers["joined_at.asc"]["reviewAssignments"]
    assert [row["name"] for row in assignments["reviewers"]] == ["Bob", "丁"]
    assert all(data["reviewAssignments"] == assignments for data in answers.values())


@pytest.mark.parametrize("sort", MEMBER_SORTS)
async def test_the_pages_put_together_are_the_whole_order(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    task = await _mixed_task(client, account_db)

    pages = [
        await overview(task.leader, task.id, sort=sort, limit=3, offset=offset)
        for offset in (0, 3, 6, 40)
    ]

    names = [_without_the_caller(page) for page in pages]
    assert [name for page in names for name in page] == ORDERS[sort]
    assert [len(page["members"]["items"]) for page in pages] == [3, 3, 1, 0]
    assert [page["members"]["total"] for page in pages] == [7] * 4
    assert [page["members"]["hasMore"] for page in pages] == [True, True, False, False]


async def _add_many(db: AsyncSession, task_id: uuid.UUID, count: int) -> None:
    """Add ``count`` annotators, whose names count down while they join one after another."""
    users = [
        {
            "id": uuid.uuid4(),
            "name": f"M{count - number:03}",
            "email": f"m{number}@example.com",
            "role": "user",
            "is_active": True,
        }
        for number in range(count)
    ]
    await db.execute(insert(User), users)
    await db.execute(
        insert(TaskMembership),
        [
            {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "user_id": user["id"],
                "task_role": "annotator",
                "membership_status": "active",
                "created_at": DAY + timedelta(minutes=number),
            }
            for number, user in enumerate(users)
        ],
    )
    await db.commit()


async def _statements(
    app: FastAPI, leader: Browser, task_id: uuid.UUID, offset: int
) -> tuple[list[str], list[str]]:
    with sent_statements(app.state.engine.sync_engine) as sent:
        data = await overview(leader, task_id, sort="name.asc", limit=50, offset=offset)
    return _names(data), list(sent)


async def test_a_later_page_costs_no_more_statements(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """150 members and their leader are two reads of accounts, whatever page is asked for."""
    leader, task_id = await create_task(client, account_db)
    await _add_many(account_db, task_id, 150)

    first, sent_first = await _statements(app, leader, task_id, 0)
    third, sent_third = await _statements(app, leader, task_id, 100)

    assert first[1:] == [f"M{number:03}" for number in range(1, 50)]
    assert third == [f"M{number:03}" for number in range(100, 150)]
    assert len(sent_first) == len(sent_third)
    for sent in (sent_first, sent_third):
        assert len([each for each in sent if "FROM users WHERE users.id IN" in each]) == 2
