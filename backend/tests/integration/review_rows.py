"""Raw rows of the three review tables, for the schema and migration tests.

They hang on the chain of ``annotation_work_rows.write_chain`` and are written with Core
``insert``, so nothing of the application stands between the write and the constraint under test.
Each function returns a complete, valid row that a test overrides key by key.
"""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.task.models import TaskMembership
from tests.integration.annotation_work_rows import WHEN, TaskScope, WorkChain
from tests.integration.dataset_rows import write_user

REVIEW_TABLES = frozenset(
    {
        "annotation_review_unit",
        "annotation_review_draft",
        "annotation_review_submission_revision",
    }
)


def unit_row(chain: WorkChain, **overrides: Any) -> dict[str, Any]:
    """Return a pending unit of the chain's slot that nobody has taken."""
    return {
        "assignment_id": chain.assignment_id,
        "task_id": chain.scope.task_id,
        "run_id": chain.run_id,
        "reviewer_membership_id": None,
        "review_version": 0,
        "reviewed_at": None,
        "settled_at": None,
    } | overrides


def draft_row(chain: WorkChain, reviewer: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return a valid draft of ``reviewer`` for the chain's unit."""
    return {
        "id": uuid.uuid4(),
        "task_id": chain.scope.task_id,
        "run_id": chain.run_id,
        "assignment_id": chain.assignment_id,
        "reviewer_membership_id": reviewer,
        "decision_payload": {"outputs": []},
        "version": 1,
        "updated_at": WHEN,
        "invalidated_at": None,
    } | overrides


def revision_row(chain: WorkChain, version: int = 1, **overrides: Any) -> dict[str, Any]:
    """Return the ``version``-th review of the chain's unit."""
    return {
        "id": uuid.uuid4(),
        "assignment_id": chain.assignment_id,
        "version": version,
        "answer_version": 1,
        "decision_payload": {"outputs": []},
        "submitted_at": WHEN + timedelta(minutes=version),
    } | overrides


async def store(engine: AsyncEngine, table: str, row: dict[str, Any]) -> None:
    """Write one row of ``table`` in a transaction of its own."""
    async with engine.begin() as conn:
        await conn.execute(insert(Base.metadata.tables[table]), [row])


async def add_reviewer(engine: AsyncEngine, scope: TaskScope, email: str) -> uuid.UUID:
    """Write an account that is an active reviewer of the scope's task; return the membership."""
    user_id, membership_id = await write_user(engine, email), uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(
            insert(TaskMembership),
            [
                {
                    "id": membership_id,
                    "task_id": scope.task_id,
                    "user_id": user_id,
                    "task_role": "reviewer",
                    "membership_status": "active",
                    "created_at": WHEN,
                    "updated_at": WHEN,
                }
            ],
        )
    return membership_id
