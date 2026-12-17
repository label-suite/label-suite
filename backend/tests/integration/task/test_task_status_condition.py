"""Integration tests for ``TaskStatusCondition``, the step-4 condition that allows a set of
task statuses (task-members-settings design D2).

``TASK_GUIDELINE_WRITABLE`` lets a draft and a task waiting for IAA confirmation through,
answers every other status with ``TASK_GUIDELINE_LOCKED``, and hides an archived or
missing task behind ``NOT_FOUND``. ``TASK_DRAFT_ONLY`` is the same class with the draft
alone. Rows are written with ``tests/factories``.
"""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessContext
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey
from app.modules.task.errors import TaskGuidelineLockedError, TaskNotDraftError
from app.modules.task.service import (
    TASK_DRAFT_ONLY,
    TASK_GUIDELINE_WRITABLE,
    TaskStatusCondition,
)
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


def test_both_conditions_are_task_state_conditions_of_one_class() -> None:
    assert isinstance(TASK_GUIDELINE_WRITABLE, TaskStatusCondition)
    assert isinstance(TASK_DRAFT_ONLY, TaskStatusCondition)
    assert TASK_GUIDELINE_WRITABLE.kind == "task_state"
    assert TASK_GUIDELINE_WRITABLE.allowed == frozenset({"draft", "waiting_iaa_confirmation"})
    assert TASK_GUIDELINE_WRITABLE.refusal is TaskGuidelineLockedError
    assert TASK_DRAFT_ONLY.allowed == frozenset({"draft"})
    assert TASK_DRAFT_ONLY.refusal is TaskNotDraftError


@pytest.mark.parametrize("status", ["draft", "waiting_iaa_confirmation"])
async def test_the_guideline_is_writable_in_a_draft_and_while_waiting_for_iaa(
    account_db: AsyncSession, status: TaskStatus
) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db), status=status)

    await TASK_GUIDELINE_WRITABLE.check(_context(task.id), account_db)


@pytest.mark.parametrize("status", ["dry_run_in_progress", "official_run_in_progress", "completed"])
async def test_the_guideline_is_locked_in_every_other_status(
    account_db: AsyncSession, status: TaskStatus
) -> None:
    task = await add_task(account_db, created_by=await add_creator(account_db), status=status)

    with pytest.raises(TaskGuidelineLockedError):
        await TASK_GUIDELINE_WRITABLE.check(_context(task.id), account_db)


async def test_an_archived_or_missing_task_is_not_found_before_its_status(
    account_db: AsyncSession,
) -> None:
    creator = await add_creator(account_db)
    archived = await add_task(
        account_db, created_by=creator, status="completed", archived_by=creator
    )

    with pytest.raises(NotFoundError):
        await TASK_GUIDELINE_WRITABLE.check(_context(archived.id), account_db)
    with pytest.raises(NotFoundError):
        await TASK_GUIDELINE_WRITABLE.check(_context(uuid.uuid4()), account_db)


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
        await TASK_GUIDELINE_WRITABLE.check(platform, account_db)
