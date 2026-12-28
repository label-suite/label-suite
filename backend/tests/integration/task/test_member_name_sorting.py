"""Sorting more members by name than one read of accounts may name (#1370, design D5).

The names belong to the account module, so all of them are read before a page can be cut. The
count of statements grows with the people, never with the page.
"""

import random
import uuid
from dataclasses import dataclass

import pytest
from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.core.list_sorting import ListSorting, SortColumn
from app.core.text_order import text_key
from app.modules.account.models import User
from app.modules.task.models import TaskMembership
from app.modules.task.service import member_directory
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.support.leak_scan import sent_statements

pytestmark = pytest.mark.integration

SURNAMES = "丁王李林張郭陳黃楊蔡"
"""By their strokes, 2, 4, 7, 8, 11, 11, 11, 12, 13 and 15; the three of 11 by their codes."""
IN_ORDER = [f"{surname}{number:02}" for surname in SURNAMES for number in range(1, 26)]


@dataclass(frozen=True)
class Member:
    """A member with the name that was read for it."""

    user_id: uuid.UUID
    name: str


BY_NAME = ListSorting[Member](
    ("name.asc", "name.desc"),
    {"name": SortColumn(lambda member: text_key(member.name))},
    (),
    row_id=lambda member: member.user_id,
)


async def _task_of(db: AsyncSession, count: int) -> uuid.UUID:
    """Write a task whose members have the first ``count`` names, in any order."""
    owner = await add_user(db, email="owner@example.com", plain=None)
    task = await add_task(db, created_by=owner.id, name="A task of many")
    chance = random.Random(1370)  # noqa: S311 - only another order of made-up people
    users = [
        {
            "id": uuid.uuid4(),
            "name": name,
            "email": f"member-{number}@example.com",
            "role": "user",
            "is_active": True,
        }
        for number, name in enumerate(chance.sample(IN_ORDER[:count], count))
    ]
    if users:
        await db.execute(insert(User), users)
        members = [
            {
                "id": uuid.uuid4(),
                "task_id": task.id,
                "user_id": user["id"],
                "task_role": "annotator",
                "membership_status": "active",
            }
            for user in users
        ]
        await db.execute(insert(TaskMembership), members)
    await db.commit()
    return task.id


async def _page(db: AsyncSession, task_id: uuid.UUID, offset: int) -> tuple[list[str], int]:
    """Return one page of a hundred names and how many statements read the names."""
    of_task = select(TaskMembership.user_id).where(TaskMembership.task_id == task_id)
    user_ids = (await db.scalars(of_task)).all()
    engine = db.get_bind()
    with sent_statements(engine.engine) as sent:
        accounts = await member_directory.accounts(db, user_ids)
    rows = [Member(user_id, accounts[user_id].name or "") for user_id in user_ids]
    ordered = await BY_NAME.sort(rows, "name.asc")
    return [member.name for member in ordered[offset : offset + 100]], len(sent)


async def test_the_third_page_is_cut_from_all_the_names(account_db: AsyncSession) -> None:
    """Scenario: 超過一百位成員也依全部的姓名排."""
    task_id = await _task_of(account_db, 250)

    last, statements = await _page(account_db, task_id, 200)
    first, statements_of_first = await _page(account_db, task_id, 0)

    assert last == [f"楊{number:02}" for number in range(1, 26)] + [
        f"蔡{number:02}" for number in range(1, 26)
    ]
    assert (first[0], first[25], first[50], first[99]) == ("丁01", "王01", "李01", "林25")
    assert (statements, statements_of_first) == (3, 3)


@pytest.mark.parametrize(("count", "statements"), [(0, 0), (100, 1), (101, 2)])
async def test_one_statement_reads_a_hundred_names(
    account_db: AsyncSession, count: int, statements: int
) -> None:
    task_id = await _task_of(account_db, count)

    names, sent = await _page(account_db, task_id, 0)

    assert (names, sent) == (IN_ORDER[:count][:100], statements)


async def test_the_account_module_still_refuses_more_than_a_hundred(
    account_db: AsyncSession,
) -> None:
    too_many = [uuid.uuid4() for _ in range(101)]

    with pytest.raises(ValueError, match="at most 100"):
        await account_service.member_accounts(account_db, too_many)
