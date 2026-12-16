"""Integration tests for what the database enforces on the task tables (design D6, D7).

Covers the ``database-migration`` scenarios "任務組三張表擋下不合法的值", "任務與第一份設定要在
同一個交易寫完" and "已移除的成員資格不擋同一個角色再加入", and what task creation relies on:
a positive sampling count, one guideline version 1 per task, one creation request per account
and key, and a current guideline version of the same task. Rows are written with Core
``insert`` on the migrated database, so nothing in the application stands between the
write and the constraint.

A rejected CHECK is matched by its constraint name, which both tiers put in the message; a
name over 100 characters is refused on PostgreSQL by ``varchar(100)`` itself. A rejected
unique key is only matched as ``IntegrityError``: SQLite names the columns, not
the constraint. PostgreSQL runs share one database, so every test starts from
``downgrade base`` plus ``upgrade head`` and leaves the schema at an empty head.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import func, insert, select
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.modules.account.models import User
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMembership,
)
from tests.conftest import run_alembic
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

WHEN = datetime(2026, 12, 10, 9, 0, tzinfo=UTC)
DIGEST = "0" * 64


@pytest.fixture
async def task_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head.

    The rows are deleted before the closing ``downgrade base``: the task-creation revision
    steps down only while ``task`` is empty.
    """
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _user() -> dict[str, Any]:
    user_id = uuid.uuid4()
    return {
        "id": user_id,
        "email": f"task-{user_id.hex[:12]}@example.test",
        "name": "Task Example",
        "role": "user",
        "is_active": True,
        "is_seeder": False,
        "created_at": WHEN,
        "updated_at": WHEN,
    }


def _task(
    user_id: uuid.UUID,
    version_id: uuid.UUID,
    guideline_id: uuid.UUID | None = None,
    **overrides: Any,
) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "created_by_user_id": user_id,
        "current_config_version_id": version_id,
        "current_guideline_version_id": guideline_id or uuid.uuid4(),
        "sampling_value": 1,
        "isolation_enabled": True,
        "force_guideline": False,
        "name": "Sentiment",
        "status": "draft",
        "archived_at": None,
        "archived_by_user_id": None,
        "created_at": WHEN,
        "updated_at": WHEN,
    } | overrides


def _version(task_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "task_id": task_id,
        "version_no": 1,
        "config_payload": {"outputs": ["sentiment"]},
        "content_digest": DIGEST,
        "created_at": WHEN,
    } | overrides


def _guideline(task_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "task_id": task_id,
        "version_no": 1,
        "annotator_guideline_text": "",
        "annotator_guideline_assets": [],
        "reviewer_guideline_text": "",
        "reviewer_guideline_assets": [],
        "content_digest": DIGEST,
        "created_at": WHEN,
    } | overrides


def _creation_request(
    user_id: uuid.UUID, task_id: uuid.UUID, key: uuid.UUID, **overrides: Any
) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "user_id": user_id,
        "idempotency_key": key,
        "request_digest": DIGEST,
        "task_id": task_id,
        "created_at": WHEN,
        "expires_at": WHEN + timedelta(hours=24),
    } | overrides


def _membership(task_id: uuid.UUID, user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "task_id": task_id,
        "user_id": user_id,
        "task_role": "reviewer",
        "membership_status": "active",
        "last_activity_at": None,
        "created_at": WHEN,
        "updated_at": WHEN,
    } | overrides


async def _write_task(
    conn: AsyncConnection, user_id: uuid.UUID, **overrides: Any
) -> dict[str, Any]:
    """Write a task, its first configuration and guideline versions in the caller's transaction."""
    version_id, guideline_id = uuid.uuid4(), uuid.uuid4()
    task = _task(user_id, version_id, guideline_id, **overrides)
    await conn.execute(insert(Task), [task])
    await conn.execute(insert(TaskConfigVersion), [_version(task["id"], id=version_id)])
    await conn.execute(insert(TaskGuidelineVersion), [_guideline(task["id"], id=guideline_id)])
    return task


async def _seed(engine: AsyncEngine) -> tuple[uuid.UUID, uuid.UUID]:
    """Write one account and one task with its first version; return their ids."""
    user = _user()
    async with engine.begin() as conn:
        await conn.execute(insert(User), [user])
        task = await _write_task(conn, user["id"])
    return user["id"], task["id"]


async def _counts(engine: AsyncEngine) -> tuple[int, int, int]:
    async with engine.connect() as conn:
        return (
            (await conn.execute(select(func.count()).select_from(Task))).scalar_one(),
            (await conn.execute(select(func.count()).select_from(TaskConfigVersion))).scalar_one(),
            (await conn.execute(select(func.count()).select_from(TaskMembership))).scalar_one(),
        )


@pytest.mark.parametrize(
    ("overrides", "rejection"),
    [
        ({"status": "archived"}, "ck_task_status_allowed"),
        # PostgreSQL refuses the value at varchar(100) before the CHECK runs; SQLite checks
        # no length, so there the CHECK is what refuses it.
        ({"name": "x" * 101}, "ck_task_name_length|value too long for type character varying"),
        ({"archived_at": WHEN}, "ck_task_archived_pair"),
        ({"sampling_value": 0}, "ck_task_sampling_value_positive"),
    ],
)
async def test_the_task_table_rejects_an_invalid_value(
    task_engine: AsyncEngine, overrides: dict[str, Any], rejection: str
) -> None:
    """任務組三張表擋下不合法的值: status, name length, the archive pair and sampling 0."""
    user_id, _ = await _seed(task_engine)

    with pytest.raises(DBAPIError, match=rejection):
        async with task_engine.begin() as conn:
            await _write_task(conn, user_id, **overrides)

    assert await _counts(task_engine) == (1, 1, 0)


async def test_a_version_number_below_one_is_rejected(task_engine: AsyncEngine) -> None:
    """任務組三張表擋下不合法的值: version number 0."""
    _, task_id = await _seed(task_engine)

    with pytest.raises(IntegrityError, match="ck_task_config_version_version_no_positive"):
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskConfigVersion), [_version(task_id, version_no=0)])

    assert await _counts(task_engine) == (1, 1, 0)


async def test_a_repeated_version_number_of_the_same_task_is_rejected(
    task_engine: AsyncEngine,
) -> None:
    """任務組三張表擋下不合法的值: the same task and version number twice."""
    _, task_id = await _seed(task_engine)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskConfigVersion), [_version(task_id, version_no=1)])

    assert await _counts(task_engine) == (1, 1, 0)


@pytest.mark.parametrize(
    ("overrides", "constraint"),
    [
        ({"task_role": "owner"}, "ck_task_membership_task_role_allowed"),
        ({"membership_status": "left"}, "ck_task_membership_membership_status_allowed"),
    ],
)
async def test_the_membership_table_rejects_an_invalid_value(
    task_engine: AsyncEngine, overrides: dict[str, Any], constraint: str
) -> None:
    """任務組三張表擋下不合法的值: task role ``owner`` and member status ``left``."""
    user_id, task_id = await _seed(task_engine)

    with pytest.raises(IntegrityError, match=constraint):
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskMembership), [_membership(task_id, user_id, **overrides)])

    assert await _counts(task_engine) == (1, 1, 0)


async def test_a_task_whose_current_version_was_never_written_fails_on_commit(
    task_engine: AsyncEngine,
) -> None:
    """任務與第一份設定要在同一個交易寫完: the version the task points at is missing."""
    user_id, _ = await _seed(task_engine)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(Task), [_task(user_id, uuid.uuid4())])

    assert await _counts(task_engine) == (1, 1, 0)


async def test_a_task_pointing_at_another_tasks_version_fails_on_commit(
    task_engine: AsyncEngine,
) -> None:
    """任務與第一份設定要在同一個交易寫完: the version belongs to another existing task."""
    user_id, other_task_id = await _seed(task_engine)
    foreign = _version(other_task_id, version_no=2)
    guideline_id = uuid.uuid4()
    task = _task(user_id, foreign["id"], guideline_id)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(Task), [task])
            await conn.execute(insert(TaskConfigVersion), [foreign])
            await conn.execute(
                insert(TaskGuidelineVersion), [_guideline(task["id"], id=guideline_id)]
            )

    assert await _counts(task_engine) == (1, 1, 0)


async def test_a_task_and_its_own_first_version_commit_together(
    task_engine: AsyncEngine,
) -> None:
    """任務與第一份設定要在同一個交易寫完: the task and its own version."""
    user_id, _ = await _seed(task_engine)

    async with task_engine.begin() as conn:
        task = await _write_task(conn, user_id)

    async with task_engine.connect() as conn:
        stored = (
            await conn.execute(select(Task.current_config_version_id).where(Task.id == task["id"]))
        ).scalar_one()
    assert stored == task["current_config_version_id"]
    assert await _counts(task_engine) == (2, 2, 0)


async def test_a_removed_membership_does_not_block_rejoining_the_same_role(
    task_engine: AsyncEngine,
) -> None:
    """已移除的成員資格不擋同一個角色再加入."""
    user_id, task_id = await _seed(task_engine)

    async with task_engine.begin() as conn:
        await conn.execute(
            insert(TaskMembership), [_membership(task_id, user_id, membership_status="removed")]
        )
        await conn.execute(
            insert(TaskMembership), [_membership(task_id, user_id, membership_status="active")]
        )

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(
                insert(TaskMembership),
                [_membership(task_id, user_id, membership_status="invited")],
            )

    assert await _counts(task_engine) == (1, 1, 2)


async def _second_batch_counts(engine: AsyncEngine) -> tuple[int, int]:
    async with engine.connect() as conn:
        return (
            (
                await conn.execute(select(func.count()).select_from(TaskGuidelineVersion))
            ).scalar_one(),
            (
                await conn.execute(select(func.count()).select_from(TaskCreationRequest))
            ).scalar_one(),
        )


async def test_a_repeated_guideline_version_number_of_the_same_task_is_rejected(
    task_engine: AsyncEngine,
) -> None:
    """Two guideline versions numbered 1 for the same task are refused."""
    _, task_id = await _seed(task_engine)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskGuidelineVersion), [_guideline(task_id, version_no=1)])

    assert await _second_batch_counts(task_engine) == (1, 0)


async def test_the_same_key_of_the_same_account_is_recorded_once(
    task_engine: AsyncEngine,
) -> None:
    """Two creation requests of one account with the same key are refused."""
    user_id, task_id = await _seed(task_engine)
    key = uuid.uuid4()
    async with task_engine.begin() as conn:
        await conn.execute(insert(TaskCreationRequest), [_creation_request(user_id, task_id, key)])
        other = await _write_task(conn, user_id)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(
                insert(TaskCreationRequest), [_creation_request(user_id, other["id"], key)]
            )

    assert await _second_batch_counts(task_engine) == (2, 1)


async def test_a_task_pointing_at_another_tasks_guideline_fails_on_commit(
    task_engine: AsyncEngine,
) -> None:
    """The current guideline version must belong to the same task; checked on commit."""
    user_id, other_task_id = await _seed(task_engine)
    foreign = _guideline(other_task_id, version_no=2)
    version_id = uuid.uuid4()
    task = _task(user_id, version_id, foreign["id"])

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(Task), [task])
            await conn.execute(insert(TaskConfigVersion), [_version(task["id"], id=version_id)])
            await conn.execute(insert(TaskGuidelineVersion), [foreign])

    assert await _counts(task_engine) == (1, 1, 0)
    assert await _second_batch_counts(task_engine) == (1, 0)
