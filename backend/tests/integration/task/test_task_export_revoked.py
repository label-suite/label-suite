"""Whether an export counts as revoked is one condition, asked anew every time (5.3; D11)."""

import uuid
from collections.abc import Awaitable, Callable

import pytest
from sqlalchemy import event, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.task.models import TaskExport
from app.modules.task.repository import export_is_revoked
from tests.factories.tasks import add_membership
from tests.support.task_exports import (
    ExportTask,
    add_export,
    archive,
    export_task,
    record,
    set_member,
    unarchive,
)

pytestmark = pytest.mark.integration

type Change = Callable[[AsyncSession, ExportTask], Awaitable[None]]


async def _nothing(db: AsyncSession, task: ExportTask) -> None: ...


async def _disabled(db: AsyncSession, task: ExportTask) -> None:
    await set_member(db, task, task.leader, "disabled")


async def _removed(db: AsyncSession, task: ExportTask) -> None:
    await set_member(db, task, task.leader, "removed")


async def _invited(db: AsyncSession, task: ExportTask) -> None:
    await set_member(db, task, task.leader, "invited")


async def _only_reviewer(db: AsyncSession, task: ExportTask) -> None:
    await add_membership(db, task_id=task.task_id, user_id=task.leader, task_role="reviewer")
    await add_membership(db, task_id=task.task_id, user_id=task.leader, task_role="annotator")
    await _removed(db, task)


async def _back(db: AsyncSession, task: ExportTask) -> None:
    await _removed(db, task)
    await set_member(db, task, task.leader, "active")


async def _archived_and_back(db: AsyncSession, task: ExportTask) -> None:
    await archive(db, task)
    await unarchive(db, task)


async def _other_gone(db: AsyncSession, task: ExportTask) -> None:
    await set_member(db, task, task.other, "removed")


async def _leads_elsewhere(db: AsyncSession, task: ExportTask) -> None:
    elsewhere = await export_task(db, "two")
    await add_membership(
        db, task_id=elsewhere.task_id, user_id=task.leader, task_role="project_leader"
    )
    await _removed(db, task)


async def _account_inactive(db: AsyncSession, task: ExportTask) -> None:
    await db.execute(update(User).where(User.id == task.leader).values(is_active=False))
    await db.commit()


@pytest.mark.parametrize(
    ("change", "revoked"),
    [
        (_nothing, False),
        (archive, True),
        (_disabled, True),
        (_removed, True),
        (_invited, True),
        (_only_reviewer, True),
        (_leads_elsewhere, True),
        (_back, False),
        (_archived_and_back, False),
        (_other_gone, False),
        (_account_inactive, False),
    ],
)
async def test_an_export_is_revoked_while_its_leader_or_its_task_is_gone(
    account_db: AsyncSession, change: Change, revoked: bool
) -> None:
    task = await export_task(account_db)
    export_id = await add_export(account_db, task)
    before = await record(account_db, export_id)
    await change(account_db, task)

    assert await _asked(account_db, export_id) is revoked
    assert await record(account_db, export_id) == before


async def _asked(db: AsyncSession, export_id: uuid.UUID) -> bool | None:
    answer = await db.scalar(select(export_is_revoked()).where(TaskExport.id == export_id))
    await db.rollback()
    return answer


async def test_the_answer_comes_with_the_record_in_one_statement(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    task = await export_task(account_db)
    export_id = await add_export(account_db, task)
    sent: list[str] = []

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        sent.append(statement)

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", watch)
    try:
        row = (
            await account_db.execute(
                select(TaskExport.status, export_is_revoked().label("is_revoked")).where(
                    TaskExport.id == export_id
                )
            )
        ).one()
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", watch)

    assert (row.status, bool(row.is_revoked)) == ("processing", False)
    assert len(sent) == 1
