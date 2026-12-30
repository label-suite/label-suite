"""How long sending a review keeps the task locked in a very large run (#1229, A11).

``scripts/measure-annotation-reads.mjs`` sends this file to ``python -`` in the measured back-end
container, so it imports the application and nothing of the tests. It settles one pending unit as
the reviewer it belongs to, through the service that the route calls, and prints the seconds from
the statement that locks the task to the end of the commit. Sending on the way of the route is
measured there as well; this only tells the lock from the rest.
"""

import asyncio
import json
import time
from datetime import timedelta
from typing import Any

from celery import Celery
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.config import DatabaseSettings
from app.core.db import constant, create_engine
from app.core.permissions import PermissionKey
from app.modules.account.models import AccountSession
from app.modules.task.answer_revision import review_revision
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas.review_submission import ReviewSubmissionRequest
from app.modules.task.service.closing_actions import ClosingActionRunner
from app.modules.task.service.review_submission import ReviewSubmissionService
from app.modules.task.workspace_settings import WorkspaceCatalog

FIRST_LOCK = "UPDATE task SET"
"""What the statement that locks the task begins with; nothing waits before it."""


async def _pending(db: AsyncSession) -> tuple[Any, Any]:
    """Return a pending unit of somebody who is signed in, with its answer.

    It is the last one in the list, because the measuring script goes on from the first. The two
    are looked up one after the other: PostgreSQL plans them badly together without statistics.
    """
    unit, record, listed = AnnotationReviewUnit, AnnotationRecord, TaskRunItem
    found = (
        await db.execute(
            select(
                unit.assignment_id,
                unit.task_id,
                unit.run_id,
                TaskRun.run_type,
                TaskMembership.user_id,
                AccountSession.id.label("session_id"),
            )
            .join(TaskRun, TaskRun.id == unit.run_id)
            .join(TaskMembership, TaskMembership.id == unit.reviewer_membership_id)
            .join(AccountSession, AccountSession.user_id == TaskMembership.user_id)
            .join(
                listed,
                (listed.task_run_id == unit.run_id)
                & (listed.dataset_item_id == unit.dataset_item_id),
            )
            .where(unit.review_version == 0)
            .order_by(listed.list_position.desc())
            .limit(1)
        )
    ).one()
    answer = await db.execute(
        select(record.id, record.version, record.answer_payload).where(
            record.run_id == found.run_id,
            record.assignment_id == found.assignment_id,
            record.status != constant("abandoned"),
        )
    )
    return found, answer.one()


def _review(found: Any, answer: Any) -> ReviewSubmissionRequest:
    """Return the review that accepts every answer of the unit."""
    body = {
        "answerRevision": review_revision(found.assignment_id, answer.id, answer.version),
        "reviewRevision": "0",
        "startedAt": (utc_now() - timedelta(minutes=1)).isoformat(),
        "leadTimeMs": 1_000,
        "outputs": [
            {
                "outputType": each["kind"],
                "decision": "accept",
                "reason": "",
                "value": each["value"],
                "bypassed": each["bypassed"],
                "bypassReason": each["bypass_reason"],
            }
            for each in answer.answer_payload["outputs"]
        ],
    }
    return ReviewSubmissionRequest.model_validate_json(json.dumps(body))


async def review_once(engine: AsyncEngine) -> dict[str, float]:
    """Settle one pending unit of the database and return the seconds its task was locked."""
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as db:
        found, answer = await _pending(db)
    grant = AccessGrant(
        principal=Principal(user_id=found.user_id, session_id=found.session_id, role="user"),
        key=PermissionKey.ANNOTATION_REVIEW,
        task_id=found.task_id,
        task_roles=frozenset({"reviewer"}),
        effective_roles=frozenset({"reviewer"}),
        acting_role="reviewer",
        matrix_version=1,
    )
    times: dict[str, float] = {}

    def lock(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith(FIRST_LOCK):
            times.setdefault("locked", time.perf_counter())

    def released(_session: Session) -> None:
        if "locked" in times:
            times.setdefault("released", time.perf_counter())

    event.listen(engine.sync_engine, "before_cursor_execute", lock)
    async with sessions() as db:
        event.listen(db.sync_session, "after_commit", released)
        # Nothing is sent to the queue: other units are still waiting, so no round ends.
        runner = ClosingActionRunner(db, Celery("review-probe", set_as_current=False))
        catalog = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
        service = ReviewSubmissionService(db, runner, catalog=catalog)
        sent = await service.submit(
            grant, found.run_type, str(found.assignment_id), _review(found, answer)
        )
    assert sent.state == "finalized"
    return {"locks held": times["released"] - times["locked"]}


async def main() -> dict[str, float]:
    """Settle one unit of the configured database."""
    engine = create_engine(DatabaseSettings())
    try:
        return await review_once(engine)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(json.dumps(asyncio.run(main())))
