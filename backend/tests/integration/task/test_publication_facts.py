"""What the conditions of publishing are decided from (trial-rounds system-design §分層與類別).

``PublicationFactsReader`` over the real database: who counts follows the member status in
the task, never the platform account, and the annotators come in member-list order, because
the official run hands items out in that order (spec task-publication; #1146 ruling).
"""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import TaskMembership
from app.modules.task.publication_checks import PublicationFacts
from app.modules.task.repository import TaskSettingsRepository, TrialRoundRepository
from app.modules.task.service.publication_facts import PublicationFactsReader
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration


async def _facts(
    db: AsyncSession, task_id: uuid.UUID, source: ScriptedDatasetSource
) -> PublicationFacts:
    await db.commit()
    row = await TaskSettingsRepository(db).find_settings(task_id)
    assert row is not None
    cycle = await TrialRoundRepository(db).current_cycle(task_id)
    return await PublicationFactsReader(db, source).read(row, cycle)


async def _set(db: AsyncSession, membership_id: uuid.UUID, **values: object) -> None:
    await db.execute(
        update(TaskMembership).where(TaskMembership.id == membership_id).values(**values)
    )
    await db.commit()


@pytest.fixture
def source() -> ScriptedDatasetSource:
    return ScriptedDatasetSource(item_ids(100))


async def test_a_draft_is_read_with_its_settings_team_and_dataset(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task: ReadyTask = await add_ready_task(client, account_db, annotators=4, arbiters=2)

    facts = await _facts(account_db, task.id, source)

    assert facts == PublicationFacts(
        status="draft",
        sampling_value=20,
        min_annotators=3,
        annotator_ids=task.annotators,
        reviewers=3,
        arbiters=2,
        dataset=await source.binding(account_db, task.id),
        used_items=0,
        latest_iaa_status=None,
    )


async def test_the_annotators_come_in_member_list_order(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, annotators=4)
    joined = datetime(2026, 12, 1, tzinfo=UTC)
    order = [task.annotators[2], task.annotators[0], *sorted(task.annotators[1::2])]
    for days, member in zip((0, 1, 2, 2), order, strict=True):
        await _set(account_db, member, created_at=joined + timedelta(days=days))

    assert list((await _facts(account_db, task.id, source)).annotator_ids) == order


async def test_who_counts_follows_the_task_and_not_the_platform_account(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 平台帳號停用但任務裡仍啟用的標記員照樣被指派 (who counts)."""
    task = await add_ready_task(client, account_db, annotators=4, reviewers=1, arbiters=0)
    closed_account, disabled, removed, plain = task.annotators
    owner = (await account_db.get_one(TaskMembership, closed_account)).user_id
    await account_db.execute(update(User).where(User.id == owner).values(is_active=False))
    await account_db.commit()
    await _set(account_db, disabled, membership_status="disabled")
    await _set(account_db, removed, membership_status="removed")

    facts = await _facts(account_db, task.id, source)

    assert facts.annotator_ids == (closed_account, plain)


async def test_disabled_reviewers_and_arbiters_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, reviewers=2, arbiters=1)
    await _set(account_db, task.reviewers[0], membership_status="disabled")
    await _set(account_db, task.reviewers[2], membership_status="disabled")

    facts = await _facts(account_db, task.id, source)

    assert (facts.reviewers, facts.arbiters) == (1, 0)


async def test_only_the_current_cycle_counts_and_its_dataset_is_the_frozen_one(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db)
    frozen = source.version_id
    await add_trial_round(account_db, task.id, item_count=30, dataset_version_id=frozen)
    await close_current_cycle(account_db, task.id)
    assert (await _facts(account_db, task.id, source)).used_items == 0

    await add_trial_round(
        account_db, task.id, item_count=20, ended=True, iaa_status="done", dataset_version_id=frozen
    )
    await add_trial_round(account_db, task.id, item_count=7, ended=True, iaa_status="failed")
    facts = await _facts(account_db, task.id, source)
    assert (facts.used_items, facts.latest_iaa_status, facts.pool) == (27, "failed", 73)

    source.version_id = uuid.uuid4()
    assert (await _facts(account_db, task.id, source)).dataset is None
