"""Handing out the official run does not look at how the member list is sorted (spec
task-publication "換排序不改變輪流分派"; spec 03-03 §成員管理 第 33 條; member-list-sorting D4).
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.profile import set_user
from tests.support.publications import add_ready_task, end_round, official, published, stored_runs
from tests.support.task_members import MEMBER_SORTS, overview

pytestmark = pytest.mark.integration

JOINED = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
NAMES = ("陳艾美", "丁語彤", "王柏翰")
"""The annotators, in the order they joined; by name the first one is the last."""


@pytest.mark.parametrize("sorts", [(), MEMBER_SORTS], ids=["not-sorted", "sorted-before"])
async def test_sorting_the_members_does_not_change_the_turns(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, sorts: tuple[str, ...]
) -> None:
    """[03-03-S476] 換排序不改變輪流分派. Each of them was last active before the one before."""
    db = audit_db
    task = await add_ready_task(audit_client, db, declared=24, rows=24)
    for place, (member, name) in enumerate(zip(task.annotators, NAMES, strict=True)):
        values = {
            "created_at": JOINED + timedelta(days=place),
            "last_activity_at": JOINED + timedelta(days=9 - place),
        }
        await db.execute(update(TaskMembership).where(TaskMembership.id == member).values(**values))
        account = await db.scalar(select(TaskMembership.user_id).where(TaskMembership.id == member))
        await set_user(db, account, name=name)
    await published(task)
    await end_round(db, task.id)

    for sort in sorts:
        rows = (await overview(task.leader, task.id, sort=sort))["members"]["items"]
        if sort == "name.asc":
            shown = [row["name"] for row in rows if row["taskRole"] == "annotator"]
            assert shown == ["丁語彤", "王柏翰", "陳艾美"]
    assert (await published(task, official(1)))["itemCount"] == 4

    run = (await stored_runs(db, task.id))[1]
    chen, ting, wang = task.annotators
    assert run.assignees == [chen, ting, wang, chen]
