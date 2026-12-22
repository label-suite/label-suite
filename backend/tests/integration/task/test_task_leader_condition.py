"""Integration tests for ``TASK_LEADER_ONLY``, the "only the project leader" step-4 condition
(trial-rounds system-design §權限檢查點; spec task-publication "只有專案負責人能發布").

It looks at the roles step 3 checked, not at the "advance the task" cell, which is not
enabled. Publishing moves the task's status, so the condition says nothing about the status
and reads nothing: only the role decides. Rows are written with ``tests/factories``.
"""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessContext, PermissionDeniedError
from app.core.permissions import PermissionKey
from app.modules.task.service import TASK_LEADER_ONLY
from app.modules.task.statuses import TASK_STATUSES, TaskStatus
from tests.factories.tasks import add_task
from tests.support.task_list import add_creator

pytestmark = pytest.mark.integration


def _context(task_id: uuid.UUID | None, *roles: str) -> AccessContext:
    return AccessContext(
        principal=Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user"),
        key=PermissionKey.TASK_DETAIL_VIEW,
        task_id=task_id,
        effective_roles=frozenset(roles),
        acting_role=None,
    )


def test_the_condition_is_a_task_ownership_condition() -> None:
    assert TASK_LEADER_ONLY.kind == "task_ownership"


@pytest.mark.parametrize("status", TASK_STATUSES)
async def test_a_project_leader_passes_in_every_status(
    account_db: AsyncSession, status: TaskStatus
) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db), status=status)

    await TASK_LEADER_ONLY.check(_context(task.id, "project_leader"), account_db)
    await TASK_LEADER_ONLY.check(_context(task.id, "annotator", "project_leader"), account_db)


@pytest.mark.parametrize("roles", [("reviewer",), ("annotator",), ("annotator", "reviewer"), ()])
async def test_a_member_who_does_not_lead_the_task_is_denied(
    account_db: AsyncSession, roles: tuple[str, ...]
) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db))

    with pytest.raises(PermissionDeniedError):
        await TASK_LEADER_ONLY.check(_context(task.id, *roles), account_db)


async def test_a_context_without_a_task_is_a_programming_error(account_db: AsyncSession) -> None:
    with pytest.raises(ValueError, match="task-scoped"):
        await TASK_LEADER_ONLY.check(_context(None, "project_leader"), account_db)
