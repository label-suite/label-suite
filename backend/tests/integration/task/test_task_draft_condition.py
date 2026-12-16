"""Integration tests for ``TaskDraftCondition``, the "only a draft may be written" step-4
condition (task-settings-edit design D3; clarification Q8).

It reads the task's stored status through the real async session: a draft passes, any
other status is ``TASK_NOT_DRAFT``, and an archived or missing task is the plain
``NOT_FOUND`` that hides it. Rows are written with ``tests/factories``.
"""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessContext
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey
from app.modules.task.errors import TaskNotDraftError
from app.modules.task.service import TASK_DRAFT_ONLY, TaskDraftCondition
from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.task_list import add_creator

pytestmark = pytest.mark.integration


def _context(task_id: uuid.UUID) -> AccessContext:
    return AccessContext(
        principal=Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user"),
        key=PermissionKey.TASK_DETAIL_EDIT,
        task_id=task_id,
        effective_roles=frozenset({"project_leader"}),
        acting_role=None,
    )


def test_the_condition_is_a_task_state_condition() -> None:
    assert TASK_DRAFT_ONLY.kind == "task_state"
    assert isinstance(TASK_DRAFT_ONLY, TaskDraftCondition)


async def test_a_draft_task_passes(account_db: AsyncSession) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db))

    await TASK_DRAFT_ONLY.check(_context(task.id), account_db)


@pytest.mark.parametrize(
    "status",
    ["dry_run_in_progress", "waiting_iaa_confirmation", "official_run_in_progress", "completed"],
)
async def test_a_task_past_draft_is_not_a_draft(
    account_db: AsyncSession, status: TaskStatus
) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db), status=status)

    with pytest.raises(TaskNotDraftError):
        await TASK_DRAFT_ONLY.check(_context(task.id), account_db)


async def test_an_archived_or_missing_task_is_not_found(account_db: AsyncSession) -> None:
    creator = await add_creator(account_db)
    archived = await add_task(account_db, created_by=creator, archived_by=creator)

    with pytest.raises(NotFoundError):
        await TASK_DRAFT_ONLY.check(_context(archived.id), account_db)
    with pytest.raises(NotFoundError):
        await TASK_DRAFT_ONLY.check(_context(uuid.uuid4()), account_db)


async def test_a_context_without_a_task_is_a_programming_error(account_db: AsyncSession) -> None:
    context = _context(uuid.uuid4())
    platform = AccessContext(
        principal=context.principal,
        key=context.key,
        task_id=None,
        effective_roles=context.effective_roles,
        acting_role=None,
    )

    with pytest.raises(ValueError, match="task-scoped"):
        await TASK_DRAFT_ONLY.check(platform, account_db)
