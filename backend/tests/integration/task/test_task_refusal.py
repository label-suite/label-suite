"""Integration tests for ``explain_refusal``, the second read after a conditional task write
changed no row (task-members-settings design D3).

It reads the open task and the caller's effective roles through the real async session and
raises, in a fixed order: ``404`` for a missing or archived task, the same ``404`` for a
caller without any effective role, ``403`` for a role that is not project leader, the
status error when the task's status is outside the allowed set, and otherwise
``409 TASK_SETTINGS_CONFLICT``. Rows are written with ``tests/factories``.
"""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import PermissionDeniedError
from app.core.errors import AppError, NotFoundError
from app.modules.task.errors import (
    TaskDeleteForbiddenError,
    TaskNotDraftError,
    TaskSettingsConflictError,
)
from app.modules.task.models import MembershipStatus, Task
from app.modules.task.service import TaskRoleReader
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.statuses import TaskStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.task_list import add_creator

pytestmark = pytest.mark.integration

DRAFT: frozenset[TaskStatus] = frozenset({"draft"})


def _principal(user_id: uuid.UUID) -> Principal:
    return Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")


async def _leader_task(
    db: AsyncSession, *, status: TaskStatus = "draft", archived: bool = False
) -> tuple[Task, uuid.UUID]:
    creator = await add_creator(db)
    leader = (await add_user(db, email=f"leader-{uuid.uuid4().hex[:8]}@example.com")).id
    task = await add_task(
        db, created_by=creator, status=status, archived_by=creator if archived else None
    )
    await add_membership(db, task_id=task.id, user_id=leader, task_role="project_leader")
    return task, leader


async def _explain(
    db: AsyncSession,
    task_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    allowed: frozenset[TaskStatus] = DRAFT,
    refusal: type[AppError] = TaskNotDraftError,
    forbidden: type[AppError] = PermissionDeniedError,
    stale: type[AppError] = TaskSettingsConflictError,
    check_roles: bool = True,
) -> None:
    await explain_refusal(
        db,
        TaskRoleReader(),
        _principal(user_id),
        task_id,
        allowed=allowed,
        refusal=refusal,
        forbidden=forbidden,
        stale=stale,
        check_roles=check_roles,
    )


async def test_a_missing_task_is_not_found(account_db: AsyncSession) -> None:
    with pytest.raises(NotFoundError):
        await _explain(account_db, uuid.uuid4(), uuid.uuid4())


async def test_an_archived_task_is_not_found_even_for_its_leader(
    account_db: AsyncSession,
) -> None:
    task, leader = await _leader_task(account_db, status="completed", archived=True)

    with pytest.raises(NotFoundError):
        await _explain(account_db, task.id, leader)


@pytest.mark.parametrize("membership_status", ["disabled", "removed"])
async def test_a_caller_without_an_effective_role_is_not_found(
    account_db: AsyncSession, membership_status: MembershipStatus
) -> None:
    task, _leader = await _leader_task(account_db, status="completed")
    lapsed = (await add_user(account_db, email="lapsed@example.com")).id
    await add_membership(
        account_db,
        task_id=task.id,
        user_id=lapsed,
        task_role="project_leader",
        membership_status=membership_status,
    )

    with pytest.raises(NotFoundError):
        await _explain(account_db, task.id, lapsed)


async def test_a_role_that_is_no_longer_project_leader_is_forbidden_before_the_status(
    account_db: AsyncSession,
) -> None:
    task, _leader = await _leader_task(account_db, status="completed")
    reviewer = (await add_user(account_db, email="reviewer@example.com")).id
    await add_membership(account_db, task_id=task.id, user_id=reviewer, task_role="reviewer")

    with pytest.raises(PermissionDeniedError):
        await _explain(account_db, task.id, reviewer)
    with pytest.raises(TaskDeleteForbiddenError):
        await _explain(account_db, task.id, reviewer, forbidden=TaskDeleteForbiddenError)


@pytest.mark.parametrize(
    "status",
    ["dry_run_in_progress", "waiting_iaa_confirmation", "official_run_in_progress", "completed"],
)
async def test_a_status_outside_the_allowed_set_raises_the_status_error(
    account_db: AsyncSession, status: TaskStatus
) -> None:
    task, leader = await _leader_task(account_db, status=status)

    with pytest.raises(TaskNotDraftError):
        await _explain(account_db, task.id, leader)


async def test_the_status_error_is_the_one_the_caller_names(account_db: AsyncSession) -> None:
    class Locked(AppError):
        status_code = 409
        code = "LOCKED"
        message_key = "common.not_found"

    task, leader = await _leader_task(account_db, status="completed")

    with pytest.raises(Locked):
        await _explain(
            account_db,
            task.id,
            leader,
            allowed=frozenset({"draft", "waiting_iaa_confirmation"}),
            refusal=Locked,
        )


async def test_an_allowed_status_for_its_leader_is_a_settings_conflict(
    account_db: AsyncSession,
) -> None:
    task, leader = await _leader_task(account_db, status="waiting_iaa_confirmation")

    with pytest.raises(TaskSettingsConflictError):
        await _explain(
            account_db,
            task.id,
            leader,
            allowed=frozenset({"draft", "waiting_iaa_confirmation"}),
        )


async def test_the_last_error_can_be_named_by_the_caller(account_db: AsyncSession) -> None:
    task, leader = await _leader_task(account_db)

    with pytest.raises(TaskNotDraftError):
        await _explain(account_db, task.id, leader, stale=TaskNotDraftError)


async def test_skipping_the_role_read_goes_straight_to_the_status(
    account_db: AsyncSession,
) -> None:
    task, _leader = await _leader_task(account_db, status="completed")
    stranger = uuid.uuid4()

    with pytest.raises(TaskNotDraftError):
        await _explain(account_db, task.id, stranger, check_roles=False)
    with pytest.raises(NotFoundError):
        await _explain(account_db, uuid.uuid4(), stranger, check_roles=False)
