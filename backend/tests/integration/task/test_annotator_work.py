"""An annotator's own numbers and the item to go on with (spec annotator-work-stats).

The rounds, the assignments and the records are real rows. ``AnnotatorWorkReader`` is asked the
way the task card and, later, the dashboard (#736) ask it: with one share or with several.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskAnnotationAssignment, TaskMembership, TaskRunItem
from app.modules.task.repository import AnnotationWorkRepository, RunProgressRepository
from app.modules.task.service import AnnotatorWork, AnnotatorWorkReader, ShareKey
from tests.support.annotation_list import DRAFT, SENT, UNTOUCHED, exclude_slot, resubmit, work_on
from tests.support.leak_scan import sent_statements
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.trial_rounds import RoundRow, add_official_run, add_trial_round

pytestmark = pytest.mark.integration

TAIPEI = timezone(timedelta(hours=8))
NOW = datetime(2026, 12, 23, 10, 0, tzinfo=TAIPEI)


@pytest.fixture
async def task(client: httpx.AsyncClient, account_db: AsyncSession) -> ReadyTask:
    return await add_ready_task(client, account_db, status="dry_run_in_progress")


async def _read(db: AsyncSession, member: uuid.UUID, run: RoundRow) -> AnnotatorWork:
    share = ShareKey(member, run.run_id)
    return (await AnnotatorWorkReader(db).read([share], now=NOW))[share]


async def _resumes_at(db: AsyncSession, member: uuid.UUID, run: RoundRow) -> int | None:
    """Return the list position of the item to go on with; the item must be in the run."""
    share = ShareKey(member, run.run_id)
    reader = AnnotatorWorkReader(db)
    items = await reader.resume_items(await reader.read([share], now=NOW))
    if share not in items:
        return None
    position = await db.scalar(
        select(TaskRunItem.list_position).where(
            TaskRunItem.task_run_id == run.run_id, TaskRunItem.dataset_item_id == items[share]
        )
    )
    assert position is not None
    return position


# --- 快速繼續 ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("states", "position"),
    [
        pytest.param([SENT, UNTOUCHED, SENT, UNTOUCHED, DRAFT], 4, id="S37"),
        pytest.param([SENT, DRAFT, DRAFT, SENT, SENT], 3, id="S38"),
        pytest.param([SENT] * 5, 5, id="S39"),
    ],
)
async def test_going_on_follows_the_order_of_precedence(
    account_db: AsyncSession, task: ReadyTask, states: Sequence[str | None], position: int
) -> None:
    """[04-01-S37][04-01-S38][04-01-S39] Scenarios: 最新未完成有優先序; 沒有待處理就取已儲存;
    全部做完就回退最後一筆. Somebody else's unfinished item stands last."""
    me, other, _ = task.annotators
    run = await add_trial_round(account_db, task.id, holders=[*[me] * 5, other])
    await work_on(account_db, task.id, run, [*states, UNTOUCHED])

    assert await _resumes_at(account_db, me, run) == position


async def test_going_on_stays_in_the_round_asked_for(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    """[04-01-S213] Scenario: 試標的快速繼續只看指定回合."""
    me, other, _ = task.annotators
    first = await add_trial_round(account_db, task.id, holders=[me] * 12, ended=True)
    second = await add_trial_round(account_db, task.id, holders=[*[me] * 10, other])
    await work_on(account_db, task.id, first, [SENT] * 12)
    await work_on(account_db, task.id, second, [*[SENT] * 10, UNTOUCHED])

    assert await _resumes_at(account_db, me, second) == 10
    assert await _resumes_at(account_db, me, first) == 12


async def test_nothing_assigned_has_nothing_to_go_on_with(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    run = await add_trial_round(account_db, task.id, holders=[task.annotators[1]])

    work = await _read(account_db, task.annotators[0], run)

    assert (work.item_count, work.stats, work.resume_position) == (0, None, None)
    assert await _resumes_at(account_db, task.annotators[0], run) is None


# --- 今日完成 ------------------------------------------------------------------------


async def test_today_begins_at_midnight_in_taipei(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    """[04-01-S214] Scenario: 今日完成從台北時間零點起算. The item of the day before is changed and
    submitted again today; the first submission is the one that counts (#1321)."""
    me = task.annotators[0]
    run = await add_trial_round(account_db, task.id, holders=[me] * 5)
    midnight = datetime(2026, 12, 23, tzinfo=TAIPEI)
    times = [midnight - timedelta(milliseconds=1), midnight, midnight + timedelta(hours=9)]
    await work_on(account_db, task.id, run, [SENT] * 3, at=[at.astimezone(UTC) for at in times])
    await resubmit(account_db, run.slots[0], NOW.astimezone(UTC))

    work = await _read(account_db, me, run)

    assert work.stats is not None
    assert work.stats.submitted_today == 2


async def test_only_the_round_looked_at_counts(account_db: AsyncSession, task: ReadyTask) -> None:
    """Scenario: 只算正在看的回合."""
    me = task.annotators[0]
    first = await add_trial_round(account_db, task.id, holders=[me] * 5, ended=True)
    second = await add_trial_round(account_db, task.id, holders=[me] * 2)
    await work_on(account_db, task.id, first, [SENT] * 5, at=NOW.astimezone(UTC))
    await work_on(account_db, task.id, second, [SENT, UNTOUCHED], at=NOW.astimezone(UTC))

    work = await _read(account_db, me, second)

    assert work.stats is not None
    assert (work.item_count, work.stats.submitted_today) == (2, 1)


# --- 只算自己那一份 --------------------------------------------------------------------


async def test_other_people_and_excluded_items_do_not_count(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    """Scenario: 別人的與被排除的都不算, a tenth of its size."""
    me, other, third = task.annotators
    run = await add_trial_round(account_db, task.id, holders=[*[me] * 9, *[other] * 3, third])
    await work_on(account_db, task.id, run, [*[SENT] * 4, *[UNTOUCHED] * 5, *[SENT] * 3, DRAFT])
    # Taken back from him and then excluded: unassigned, with a draft that was given up.
    await _give_up(account_db, task.id, run.slots[8])
    await exclude_slot(account_db, run.slots[8])

    mine = await _read(account_db, me, run)

    assert (mine.item_count, mine.stats and mine.stats.completion_rate) == (8, Decimal("50.0"))
    everybody = [await _read(account_db, member, run) for member in task.annotators]
    counted = await RunProgressRepository(account_db).slot_counts(task.id, run.run_id)
    assert counted is not None
    assert counted.unassigned == 0
    assert sum(work.item_count for work in everybody) == counted.submitted + counted.unsubmitted
    assert sum(work.by_status["submitted"] for work in everybody) == counted.submitted


async def _give_up(db: AsyncSession, task_id: uuid.UUID, slot_id: uuid.UUID) -> None:
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot_id)
        .values(assignee_membership_id=None)
    )
    await db.commit()


async def test_a_member_who_comes_back_starts_anew(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    """Scenario: 移除後又加回來: the new membership has its own share."""
    former = task.annotators[0]
    user_id = await account_db.scalar(
        select(TaskMembership.user_id).where(TaskMembership.id == former)
    )
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == former)
        .values(membership_status="removed")
    )
    back = TaskMembership(
        id=uuid.uuid4(),
        task_id=task.id,
        user_id=user_id,
        task_role="annotator",
        membership_status="active",
    )
    account_db.add(back)
    await account_db.commit()
    run = await add_trial_round(account_db, task.id, holders=[*[former] * 5, *[back.id] * 3])
    await work_on(account_db, task.id, run, [SENT] * 5)

    work = await _read(account_db, back.id, run)

    assert work.item_count == 3
    assert work.stats is not None
    assert (work.stats.completion_rate, work.stats.all_submitted) == (Decimal("0.0"), False)


async def test_after_being_disabled_only_the_submitted_ones_are_left(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    """Scenario: 停用後重新啟用: what disabling does to the assignments is #766's own write."""
    me = task.annotators[0]
    run = await add_trial_round(account_db, task.id, holders=[me] * 10)
    await work_on(account_db, task.id, run, [*[SENT] * 4, DRAFT])
    repository = AnnotationWorkRepository(account_db)
    await repository.abandon_drafts(task.id, me, NOW.astimezone(UTC))
    await repository.release_unsubmitted(task.id, me, NOW.astimezone(UTC))
    await account_db.commit()

    work = await _read(account_db, me, run)

    assert work.item_count == 4
    assert work.stats is not None
    assert (work.stats.completion_rate, work.stats.all_submitted) == (Decimal("100.0"), True)


# --- 一次問很多份 ----------------------------------------------------------------------


async def test_three_tasks_at_once_are_the_same_as_one_by_one(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenarios: 進度與儀表板同源 (the source); 還沒有工時來源."""
    shares = []
    for done in (2, 5, 0):
        task = await add_ready_task(client, account_db, status="dry_run_in_progress")
        me = task.annotators[0]
        run = await add_trial_round(account_db, task.id, holders=[*[me] * 5, task.annotators[1]])
        await work_on(account_db, task.id, run, [SENT] * done)
        shares.append(ShareKey(me, run.run_id))
    nothing = ShareKey(uuid.uuid4(), shares[0].run_id)
    reader = AnnotatorWorkReader(account_db)

    with sent_statements(migrated_engine.sync_engine) as sent:
        together = await reader.read([*shares, nothing], now=NOW)
        items = await reader.resume_items(together)
    alone = {share: (await reader.read([share], now=NOW))[share] for share in shares}

    assert len(sent) == 2
    assert not any("answer_payload" in statement for statement in sent)
    assert {share: together[share] for share in shares} == alone
    assert set(items) == set(shares)
    assert together[nothing].item_count == 0
    stats = [together[share].stats for share in shares]
    assert [each and each.completion_rate for each in stats] == [
        Decimal("40.0"),
        Decimal("100.0"),
        Decimal("0.0"),
    ]
    assert [each and each.all_submitted for each in stats] == [False, True, False]
    assert all(each is not None and each.average_minutes_per_item is None for each in stats)


async def test_two_runs_of_one_task_are_two_shares(
    account_db: AsyncSession, task: ReadyTask
) -> None:
    me, other, _ = task.annotators
    trial = await add_trial_round(account_db, task.id, holders=[me] * 2, ended=True)
    official = await add_official_run(
        account_db, task.id, round_id=trial.round_id, holders=[me, other, me, me]
    )
    await work_on(account_db, task.id, trial, [SENT] * 2)
    shares = [ShareKey(me, trial.run_id), ShareKey(other, official.run_id)]

    found = await AnnotatorWorkReader(account_db).read(shares, now=NOW)

    assert set(found) == set(shares)
    assert [found[share].item_count for share in shares] == [2, 1]
    assert (await _read(account_db, me, official)).item_count == 3


async def test_asking_for_nothing_asks_the_database_nothing(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    reader = AnnotatorWorkReader(account_db)

    with sent_statements(migrated_engine.sync_engine) as sent:
        assert await reader.read([], now=NOW) == {}
        assert await reader.resume_items({}) == {}

    assert sent == []
