"""Who can read the history at all, and of which run (annotation-history D1, D3).

Covers the spec ``annotation-history`` requirements "沒有有效成員資格的人什麼都拿不到", "不同回合的
事件互不可見", "還沒送出的審核判斷不留事件" and the names in "事件記下真正動手的人".
"""

import uuid
from dataclasses import replace
from datetime import UTC, datetime

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import Task
from app.modules.task.service import HistoryReader
from tests.factories.accounts import add_user
from tests.support.history import (
    GivenStandings,
    HistoryScene,
    Person,
    add_person,
    add_scene,
    membership_status,
    shown,
    submit_slot,
)
from tests.support.history_reading import (
    Told,
    activity,
    assert_levels,
    assert_nothing_of,
    everybody,
    only,
    tell,
    timeline,
)

pytestmark = pytest.mark.integration


async def _submitted(db: AsyncSession, scene: HistoryScene, number: int = 1) -> Told:
    event = await tell(db, scene.slots[0], scene.annotators[0], "submitted", number)
    await submit_slot(db, scene.slots[0])
    return event


async def test_whoever_is_no_effective_member_is_no_viewer(account_db: AsyncSession) -> None:
    """有效的成員讀得到自己有權看的事件; 沒有有效資格的人拿不到任何事件."""
    scene = await add_scene(account_db)
    event = await _submitted(account_db, scene)
    slot, task_id = scene.slots[0], scene.task_id
    assert_levels(
        await timeline(account_db, scene.annotators[0], slot, task_id=task_id), content=[event]
    )

    admin = await add_user(
        account_db, email="history-admin@example.com", role="super_admin", plain=None
    )
    outsider = await add_user(account_db, email="history-nobody@example.com", plain=None)
    await membership_status(account_db, scene.annotators[1], "disabled")
    await membership_status(account_db, scene.arbiter, "removed")
    reader = HistoryReader(account_db)
    asked = [
        *((admin.id, role) for role in ("annotator", "reviewer", "project_leader")),
        (outsider.id, "annotator"),
        (scene.annotators[1].user_id, "annotator"),
        (scene.arbiter.user_id, "reviewer"),
        (scene.annotators[0].user_id, "reviewer"),
        (scene.annotators[0].user_id, "project_leader"),
    ]

    viewers = [await reader.viewer(task_id, user_id, role) for user_id, role in asked]  # type: ignore[arg-type]

    assert viewers == [None] * len(asked)


async def test_an_archived_task_has_no_viewers(account_db: AsyncSession) -> None:
    scene = await add_scene(account_db)
    await _submitted(account_db, scene)
    await account_db.execute(
        update(Task)
        .where(Task.id == scene.task_id)
        .values(archived_at=datetime.now(UTC), archived_by_user_id=scene.leader.user_id)
    )
    await account_db.commit()

    for person in everybody(scene):
        assert await timeline(account_db, person, scene.slots[0], task_id=scene.task_id) is None


async def test_a_member_of_one_task_reads_nothing_of_another(account_db: AsyncSession) -> None:
    mine, other = await add_scene(account_db), await add_scene(account_db)
    await _submitted(account_db, other)
    slot = other.slots[0]
    standings = GivenStandings().give(mine.reviewer, slot, reviews=True)

    rows = await timeline(account_db, mine.reviewer, slot, standings, task_id=mine.task_id)
    page = await activity(account_db, mine.reviewer, [slot], standings, task_id=mine.task_id)

    assert (rows, page) == ((), {})


async def test_the_events_of_a_disabled_actor_stay_with_his_name(
    account_db: AsyncSession,
) -> None:
    """做事的人被停用不影響他的事件."""
    scene = await add_scene(account_db)
    submitted = await _submitted(account_db, scene)
    reviewed = await tell(account_db, scene.slots[0], scene.reviewer, "modified", 2)
    await membership_status(account_db, scene.reviewer, "disabled")
    standings = GivenStandings().give(scene.arbiter, scene.slots[0], reviews=True)

    rows = await timeline(
        account_db, scene.arbiter, scene.slots[0], standings, task_id=scene.task_id
    )

    assert_levels(rows, timed=[submitted, reviewed])
    assert only(rows, reviewed).actor.name == scene.reviewer.name


async def test_a_deleted_account_is_shown_by_its_code(account_db: AsyncSession) -> None:
    """操作者的帳號刪除後改成短碼."""
    scene = await add_scene(account_db)
    event = await _submitted(account_db, scene)
    author = scene.annotators[0]
    await account_db.execute(
        update(User)
        .where(User.id == author.user_id)
        .values(anonymized_at=datetime.now(UTC), anonymized_code="K7Q2MX", is_active=False)
    )
    await account_db.commit()

    rows = await timeline(account_db, scene.reviewer, scene.slots[0], task_id=scene.task_id)

    actor = only(rows, event).actor
    assert (actor.name, actor.deleted_code) == (None, "K7Q2MX")
    assert author.name not in shown(rows)
    assert "@example.com" not in shown(rows)


async def test_a_slot_tells_nothing_of_the_same_item_in_another_round(
    account_db: AsyncSession,
) -> None:
    """只讀到這一回合的事件; 別的回合完全不在輸出裡."""
    first = await add_scene(account_db, revealed=True)
    second = await add_scene(account_db, people=first)
    earlier = [
        await _submitted(account_db, first, 1),
        await tell(account_db, first.slots[0], first.reviewer, "modified", 2),
    ]
    now = await _submitted(account_db, second, 3)
    slot = second.slots[0]
    standings = GivenStandings()
    for old_or_new in (first.slots[0], slot):
        standings.give(first.reviewer, old_or_new, reviews=True)
        standings.give(first.arbiter, old_or_new, arbitrates=True)
        standings.give(first.leader, old_or_new, rules=True)
    readers = (first.annotators[0], first.reviewer, first.arbiter, first.leader)

    for person in readers:
        rows = await timeline(account_db, person, slot, standings, task_id=first.task_id)
        assert [row.id for row in rows or ()] == [now.id]
        assert_nothing_of(rows, *earlier)


async def test_a_submitted_review_is_read_with_its_content(account_db: AsyncSession) -> None:
    """送出之後看得到決定."""
    scene = await add_scene(account_db)
    await _submitted(account_db, scene)
    reviewed = await tell(account_db, scene.slots[0], scene.reviewer, "modified", 2)
    standings = GivenStandings().give(scene.arbiter, scene.slots[0], arbitrates=True)

    rows = await timeline(
        account_db, scene.arbiter, scene.slots[0], standings, task_id=scene.task_id
    )

    assert [row.id for row in rows or ()][0] == reviewed.id
    assert getattr(only(rows, reviewed), "snapshot", None) is not None


async def test_the_role_comes_from_the_database_and_not_from_the_caller(
    account_db: AsyncSession,
) -> None:
    scene = await add_scene(account_db)
    await _submitted(account_db, scene)
    pretender = replace(scene.annotators[1], role="reviewer")

    assert await timeline(account_db, pretender, scene.slots[0], task_id=scene.task_id) is None
    stranger = Person(uuid.uuid4(), "nobody", uuid.uuid4(), "reviewer")
    assert await timeline(account_db, stranger, scene.slots[0], task_id=scene.task_id) is None
    added = await add_person(
        account_db, scene.task_id, "reviewer", user_id=pretender.user_id, name=pretender.name
    )
    assert await timeline(account_db, added, scene.slots[0], task_id=scene.task_id) is not None
