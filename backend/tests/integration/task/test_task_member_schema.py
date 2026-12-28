"""Integration tests for the task-member revision ``5fc62f3609c4`` (task-members-settings).

The revision adds ``task.min_annotators`` and ``task.reset_setting_keys``, the unique index
``uq_task_membership_task_id_id`` and the tables ``task_reviewer_roster_member`` and
``task_member_invitation``, without rebuilding any existing table. These tests check what
the database enforces on them: the minimum annotator count and its default for new and
existing tasks, the roster's composite foreign key to a membership of the same task, and
the invitation's two unique keys and its task-role CHECK. The structure at head and the
model drift are checked in ``test_task_schema.py``, the revision chain in
``tests/integration/test_task_creation_migration.py``.

Rows are written with Core ``insert`` so nothing in the application stands between the
write and the constraint. A rejected CHECK is matched by its name, which both tiers put in
the message; a rejected unique or foreign key only as ``IntegrityError``, because SQLite
names the columns, not the constraint. PostgreSQL runs share one database, so every test
starts from ``downgrade base`` plus ``upgrade head`` and leaves the schema at an empty head.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import JSON, DateTime, Uuid, column, insert, select, table
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.modules.account.models import User
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
    TaskMembership,
    TaskReviewerRosterMember,
)
from tests.conftest import run_alembic
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

TASK_CREATION_REVISION = "be8c6af4c475"
WHEN = datetime(2026, 12, 17, 9, 0, tzinfo=UTC)
DIGEST = "0" * 64

# ``task`` as the task-creation revision leaves it, without the columns under test.
_TASK_BEFORE = table(
    "task",
    column("id", Uuid),
    column("created_by_user_id", Uuid),
    column("current_config_version_id", Uuid),
    column("current_guideline_version_id", Uuid),
    column("sampling_value"),
    column("name"),
    column("status"),
    column("created_at", DateTime(timezone=True)),
    column("updated_at", DateTime(timezone=True)),
)


@pytest.fixture
async def task_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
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
        "email": f"member-{user_id.hex[:12]}@example.test",
        "name": "Member Example",
        "role": "user",
        "is_active": True,
        "is_seeder": False,
        "created_at": WHEN,
        "updated_at": WHEN,
    }


def _task_row(user_id: uuid.UUID) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "created_by_user_id": user_id,
        "current_config_version_id": uuid.uuid4(),
        "current_guideline_version_id": uuid.uuid4(),
        "sampling_value": 1,
        "name": "Sentiment",
        "status": "draft",
        "created_at": WHEN,
        "updated_at": WHEN,
    }


async def _write_task(conn: AsyncConnection, user_id: uuid.UUID, **overrides: Any) -> uuid.UUID:
    """Write a task and its first two versions in the caller's transaction; return its id."""
    task = _task_row(user_id) | overrides
    await conn.execute(insert(_TASK_BEFORE if not overrides else Task), [task])
    await conn.execute(
        insert(TaskConfigVersion),
        [
            {
                "id": task["current_config_version_id"],
                "task_id": task["id"],
                "version_no": 1,
                "config_payload": {"outputs": ["sentiment"]},
                "content_digest": DIGEST,
                "created_at": WHEN,
            }
        ],
    )
    await conn.execute(
        insert(TaskGuidelineVersion),
        [
            {
                "id": task["current_guideline_version_id"],
                "task_id": task["id"],
                "version_no": 1,
                "annotator_guideline_text": "",
                "annotator_guideline_assets": [],
                "reviewer_guideline_text": "",
                "reviewer_guideline_assets": [],
                "content_digest": DIGEST,
                "created_at": WHEN,
            }
        ],
    )
    return uuid.UUID(str(task["id"]))


async def _seed(engine: AsyncEngine) -> tuple[uuid.UUID, uuid.UUID]:
    """Write one account and one task; return their ids."""
    user = _user()
    async with engine.begin() as conn:
        await conn.execute(insert(User), [user])
        task_id = await _write_task(conn, user["id"])
    return user["id"], task_id


async def _add_membership(engine: AsyncEngine, task_id: uuid.UUID, user_id: uuid.UUID) -> uuid.UUID:
    membership_id = uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(
            insert(TaskMembership),
            [
                {
                    "id": membership_id,
                    "task_id": task_id,
                    "user_id": user_id,
                    "task_role": "reviewer",
                    "membership_status": "active",
                    "created_at": WHEN,
                    "updated_at": WHEN,
                }
            ],
        )
    return membership_id


def _invitation(task_id: uuid.UUID, user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "task_id": task_id,
        "email": "invitee@example.test",
        "task_role": "annotator",
        "token_hash": uuid.uuid4().hex * 2,
        "invited_by_user_id": user_id,
        "created_at": WHEN,
    } | overrides


async def test_a_new_task_takes_two_annotators_and_no_reset_keys_from_the_server(
    task_engine: AsyncEngine,
) -> None:
    _, task_id = await _seed(task_engine)

    async with task_engine.connect() as conn:
        row = (
            await conn.execute(
                select(Task.min_annotators, Task.reset_setting_keys).where(Task.id == task_id)
            )
        ).one()

    assert tuple(row) == (2, [])


async def test_a_minimum_of_one_annotator_is_the_least(task_engine: AsyncEngine) -> None:
    user_id, _ = await _seed(task_engine)

    async with task_engine.begin() as conn:
        await _write_task(conn, user_id, min_annotators=1)
    with pytest.raises(DBAPIError, match="ck_task_min_annotators_minimum"):
        async with task_engine.begin() as conn:
            await _write_task(conn, user_id, min_annotators=0)


async def test_an_existing_task_reads_two_annotators_after_the_upgrade(
    task_engine: AsyncEngine,
) -> None:
    await run_alembic(task_engine, "downgrade", TASK_CREATION_REVISION)
    _, task_id = await _seed(task_engine)

    await run_alembic(task_engine, "upgrade", "head")
    async with task_engine.connect() as conn:
        row = (
            await conn.execute(
                select(
                    table(
                        "task",
                        column("id", Uuid),
                        column("min_annotators"),
                        column("reset_setting_keys", JSON().with_variant(JSONB(), "postgresql")),
                    )
                ).where(column("id", Uuid) == task_id)
            )
        ).one()

    assert (row.min_annotators, row.reset_setting_keys) == (2, [])


async def test_the_roster_accepts_a_membership_of_the_same_task(
    task_engine: AsyncEngine,
) -> None:
    user_id, task_id = await _seed(task_engine)
    membership_id = await _add_membership(task_engine, task_id, user_id)

    async with task_engine.begin() as conn:
        await conn.execute(
            insert(TaskReviewerRosterMember),
            [{"task_id": task_id, "reviewer_membership_id": membership_id, "sort_order": 0}],
        )
    async with task_engine.connect() as conn:
        can_arbitrate = (
            await conn.execute(select(TaskReviewerRosterMember.can_arbitrate))
        ).scalar_one()

    assert can_arbitrate is False


async def test_the_roster_rejects_a_membership_of_another_task(
    task_engine: AsyncEngine,
) -> None:
    user_id, task_id = await _seed(task_engine)
    async with task_engine.begin() as conn:
        other_task_id = await _write_task(conn, user_id)
    other_membership_id = await _add_membership(task_engine, other_task_id, user_id)

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(
                insert(TaskReviewerRosterMember),
                [
                    {
                        "task_id": task_id,
                        "reviewer_membership_id": other_membership_id,
                        "sort_order": 0,
                    }
                ],
            )


async def test_an_invitation_is_unique_per_task_email_and_role(
    task_engine: AsyncEngine,
) -> None:
    user_id, task_id = await _seed(task_engine)
    async with task_engine.begin() as conn:
        await conn.execute(insert(TaskMemberInvitation), [_invitation(task_id, user_id)])
        await conn.execute(
            insert(TaskMemberInvitation),
            [_invitation(task_id, user_id, task_role="reviewer")],
        )

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskMemberInvitation), [_invitation(task_id, user_id)])


async def test_an_invitation_token_hash_is_unique(task_engine: AsyncEngine) -> None:
    user_id, task_id = await _seed(task_engine)
    token_hash = "a" * 64
    async with task_engine.begin() as conn:
        await conn.execute(
            insert(TaskMemberInvitation), [_invitation(task_id, user_id, token_hash=token_hash)]
        )

    with pytest.raises(IntegrityError):
        async with task_engine.begin() as conn:
            await conn.execute(
                insert(TaskMemberInvitation),
                [
                    _invitation(
                        task_id,
                        user_id,
                        email="someone-else@example.test",
                        token_hash=token_hash,
                    )
                ],
            )


async def test_an_invitation_cannot_offer_the_project_leader_role(
    task_engine: AsyncEngine,
) -> None:
    user_id, task_id = await _seed(task_engine)

    with pytest.raises(DBAPIError, match="ck_task_member_invitation_task_role_allowed"):
        async with task_engine.begin() as conn:
            await conn.execute(
                insert(TaskMemberInvitation),
                [_invitation(task_id, user_id, task_role="project_leader")],
            )


async def test_a_trace_keeps_one_row_per_link_with_an_allowed_role_and_outcome(
    task_engine: AsyncEngine,
) -> None:
    """The trace table of ``c3f1a9d07e52``: its key, its two CHECKs and its task."""
    _, task_id = await _seed(task_engine)
    row = {
        "token_hash": "b" * 64,
        "task_id": task_id,
        "task_role": "reviewer",
        "outcome": "resent",
    }

    async def write(**overrides: Any) -> None:
        async with task_engine.begin() as conn:
            await conn.execute(insert(TaskMemberInvitationTrace), [row | overrides])

    with pytest.raises(DBAPIError, match="ck_task_member_invitation_trace_task_role_allowed"):
        await write(task_role="project_leader")
    with pytest.raises(DBAPIError, match="ck_task_member_invitation_trace_outcome_allowed"):
        await write(outcome="expired")
    with pytest.raises(IntegrityError):
        await write(task_id=uuid.uuid4())
    await write()
    with pytest.raises(IntegrityError):
        await write(outcome="removed")
