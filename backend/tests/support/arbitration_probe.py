"""How long ruling on a unit keeps the task locked in a very large run (#1350).

``scripts/measure-annotation-reads.mjs`` sends this file to ``python -`` in the measured back-end
container, so it imports the application and nothing of the tests. It rules on one unit in dispute
as the arbiter who is signed in, through the service that the route calls, and prints the seconds
from the statement that locks the task to the end of the commit. Ruling on the way of the route is
measured there as well; this only tells the lock from the rest.
"""

import asyncio
import json
import time
import uuid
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
from app.core.db import create_engine
from app.core.permissions import PermissionKey
from app.modules.account.models import AccountSession
from app.modules.task.models import TaskMembership, TaskReviewerRosterMember, TaskRun
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import AnnotationTaskRepository
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.service.arbitration import ArbitrationService
from app.modules.task.service.closing_actions import ClosingActionRunner
from app.modules.task.service.unit_rulings import UnitRulingReader
from app.modules.task.workspace_settings import WorkspaceCatalog

FIRST_LOCK = "UPDATE task SET"
"""What the statement that locks the task begins with; nothing waits before it."""
CATALOG = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)


async def _arbiter(db: AsyncSession, task_id: uuid.UUID | None) -> Any:
    """Return an arbiter who is signed in, with the largest run of his task."""
    member, roster = TaskMembership, TaskReviewerRosterMember
    query = (
        select(
            member.task_id,
            member.user_id,
            member.id.label("membership_id"),
            AccountSession.id.label("session_id"),
            TaskRun.id.label("run_id"),
            TaskRun.run_type,
        )
        .join(roster, roster.reviewer_membership_id == member.id)
        .join(AccountSession, AccountSession.user_id == member.user_id)
        .join(TaskRun, TaskRun.task_id == member.task_id)
        .where(roster.can_arbitrate)
        .order_by(TaskRun.item_count.desc())
        .limit(1)
    )
    if task_id is not None:
        query = query.where(member.task_id == task_id)
    return (await db.execute(query)).one()


async def _ruling(db: AsyncSession, who: Any) -> tuple[uuid.UUID, ReviewArbitrationRequest]:
    """Return the unit he goes on with and a ruling that takes the reviewer's side throughout."""
    viewer = await ReviewViewerRepository(db).viewer(who.task_id, who.user_id, who.membership_id)
    unit = await ReviewerShareRepository(db).next_actionable(viewer, who.task_id, who.run_id)
    row = await AnnotationTaskRepository(db).find(who.task_id, who.user_id, "reviewer")
    assert unit is not None and row is not None
    reader = UnitRulingReader(db, catalog=CATALOG)
    found = reader.worked_out(await reader.read(row, who.run_id, unit.assignment_id))
    body = {
        "reviewRevision": str(found.review_version),
        "startedAt": (utc_now() - timedelta(minutes=1)).isoformat(),
        "leadTimeMs": 1_000,
        "items": [
            {
                "outputType": each.output_type,
                "itemKey": each.item_key,
                "choice": "reviewer",
                "reason": "",
            }
            for each in found.disputes.items
        ],
    }
    return unit.assignment_id, ReviewArbitrationRequest.model_validate_json(json.dumps(body))


async def rule_once(engine: AsyncEngine, task_id: uuid.UUID | None = None) -> dict[str, float]:
    """Rule on one unit of the database and return the seconds its task was locked.

    Without ``task_id`` it is one of the largest run there is.
    """
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as db:
        who = await _arbiter(db, task_id)
        unit_id, request = await _ruling(db, who)
    grant = AccessGrant(
        principal=Principal(user_id=who.user_id, session_id=who.session_id, role="user"),
        key=PermissionKey.ANNOTATION_REVIEW,
        task_id=who.task_id,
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
    try:
        async with sessions() as db:
            event.listen(db.sync_session, "after_commit", released)
            # Nothing is sent to the queue: other units are still in dispute, so no round ends.
            runner = ClosingActionRunner(db, Celery("arbitration-probe", set_as_current=False))
            service = ArbitrationService(db, runner, catalog=CATALOG)
            sent = await service.submit(grant, who.run_type, str(unit_id), request)
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", lock)
    assert sent.state == "finalized"
    return {"locks held": times["released"] - times["locked"]}


async def main() -> dict[str, float]:
    """Rule on one unit of the configured database."""
    engine = create_engine(DatabaseSettings())
    try:
        return await rule_once(engine)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(json.dumps(asyncio.run(main())))
