"""Two people writing to the history of one slot at the same time (annotation-history D1).

PostgreSQL only: the first transaction stays open while the second one asks for the same slot.
SQLite has one write lock for the whole file and no row locks, so there the unique key is what
keeps two numbers apart.
"""

import asyncio
import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.task.history_types import HistoryItem, HistoryWrite, WorkTiming
from app.modules.task.models import AnnotationHistoryEvent
from app.modules.task.service import record_history
from tests.conftest import TEST_DATABASE_URL
from tests.support.history import AT, HistoryScene, Person, add_scene
from tests.support.task_lock import until_one_waits

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]


def _accepting(scene: HistoryScene, actor: Person) -> HistoryWrite:
    item = HistoryItem(
        assignment_id=scene.slots[0],
        action="accepted",
        output_key="single_label",
        reason="",
        answer_changed=False,
        snapshot=None,
        source_id=None,
    )
    return HistoryWrite(
        task_id=scene.task_id,
        actor_membership_id=actor.membership_id,
        actor_task_role="reviewer",
        account_session_id=None,
        at=AT,
        timing=WorkTiming.unknown(AT),
        items=(item,),
    )


async def test_two_writers_of_one_slot_get_two_numbers(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """同時寫同一個單位時順序不重複."""
    scene = await add_scene(account_db)
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)

    async def second() -> tuple[uuid.UUID, ...]:
        async with sessions() as db:
            ids = await record_history(db, _accepting(scene, scene.arbiter))
            await db.commit()
            return ids

    async with sessions() as first:
        (earlier,) = await record_history(first, _accepting(scene, scene.reviewer))
        waiting = asyncio.create_task(second())
        await until_one_waits(migrated_engine)
        await first.commit()
    (later,) = await waiting

    rows = await account_db.execute(
        select(AnnotationHistoryEvent.id, AnnotationHistoryEvent.event_no).order_by(
            AnnotationHistoryEvent.event_no
        )
    )
    assert [tuple(row) for row in rows] == [(earlier, 1), (later, 2)]
