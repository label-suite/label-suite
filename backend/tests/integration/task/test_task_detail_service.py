"""``TaskDetailService.get`` on the test database, without HTTP (system-design §元件清單).

The grant comes from the real ``Authorizer`` over ``AdminPermissionMatrixProvider`` and
``TaskRoleReader``, the same pair ``require_permission`` builds, so the roles the service
reports are the ones step 2 read. The first two booleans are that key's cells decided for
the caller's effective roles inside the PRD ceiling; the third is whether those roles
include project leader, because ``task.lifecycle.manage`` is not enabled. The service
only reads: a task archived after the grant is ``NotFoundError`` and a failed cell read is
passed on, never turned into ``False``. Tests that change the matrix use ``matrix_db``;
``account_db`` empties the task and account tables around each test.
"""

import uuid
from collections.abc import Mapping

import pytest
from sqlalchemy import update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.auth import Principal, SystemRole
from app.core.authz import AccessGrant, Authorizer, MatrixLookup
from app.core.clock import utc_now
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey, PermissionLayer, TaskRole
from app.modules.account.models import User
from app.modules.admin.service import AdminPermissionMatrixProvider
from app.modules.task.models import Task
from app.modules.task.schemas import TaskDetailData
from app.modules.task.service import TaskDetailService, TaskRoleReader
from app.modules.task.statuses import TaskStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.task_list import set_task_cell
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

NAME = "客服對話意圖標記"


class EditCellReadFails:
    """The real matrix provider, except that reading ``task.detail.edit`` fails."""

    def __init__(self) -> None:
        self._inner = AdminPermissionMatrixProvider()
        self.failed = 0

    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        if key == PermissionKey.TASK_DETAIL_EDIT:
            self.failed += 1
            raise OperationalError("SELECT", {}, Exception("connection lost"))
        return await self._inner.lookup(db, layer, key, role_keys)


def _authorizer(matrix: AdminPermissionMatrixProvider | EditCellReadFails) -> Authorizer:
    return Authorizer(matrix, TaskRoleReader())


async def _member(
    db: AsyncSession, task_id: uuid.UUID, *roles: TaskRole, role: str = "user"
) -> User:
    user = await add_user(db, email=f"{uuid.uuid4().hex[:12]}@example.com", role=role)
    for task_role in roles:
        await add_membership(db, task_id=task_id, user_id=user.id, task_role=task_role)
    return user


async def _task(db: AsyncSession, status: TaskStatus = "draft") -> Task:
    creator = await add_user(db, email=f"creator-{uuid.uuid4().hex[:8]}@example.com")
    return await add_task(db, created_by=creator.id, name=NAME, status=status)


async def _grant(db: AsyncSession, user: User, task_id: uuid.UUID) -> AccessGrant:
    role: SystemRole = "super_admin" if user.role == "super_admin" else "user"
    principal = Principal(user_id=user.id, session_id=uuid.uuid4(), role=role)
    authorizer = _authorizer(AdminPermissionMatrixProvider())
    return await authorizer.authorize(
        principal, PermissionKey.TASK_DETAIL_VIEW, db, task_id=task_id
    )


async def _detail(db: AsyncSession, user: User, task_id: uuid.UUID) -> TaskDetailData:
    grant = await _grant(db, user, task_id)
    # A request has a session of its own; the snapshot would expire this test's objects.
    async with AsyncSession(db.bind) as session:
        authorizer = _authorizer(AdminPermissionMatrixProvider())
        return await TaskDetailService(session, authorizer=authorizer).get(grant)


def _viewer(data: TaskDetailData) -> Mapping[str, object]:
    return data.model_dump(by_alias=True, mode="json")["viewer"]


async def test_a_project_leader_reads_a_draft_with_the_initial_matrix(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 專案負責人看得到六個分頁 (the service half)."""
    task = await _task(account_db)
    leader = await _member(account_db, task.id, "project_leader")

    data = await _detail(account_db, leader, task.id)

    assert data.model_dump(by_alias=True, mode="json") == {
        "id": str(task.id),
        "name": NAME,
        "status": "draft",
        "annotationStage": None,
        "currentRoundNo": None,
        "totalItemCount": None,
        "viewer": {
            "roles": ["project_leader"],
            "canEditSettings": True,
            "canManageMembers": True,
            "canManageLifecycle": True,
            "canViewDataset": True,
            "canReplaceDataset": True,
        },
    }


async def test_a_reviewer_gets_every_boolean_false(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核員看不到成員管理 (the cells stored on stay outside the PRD ceiling)."""
    task = await _task(account_db, "waiting_iaa_confirmation")
    await set_task_cell(matrix_db, "reviewer", "task.detail.edit", True)
    await set_task_cell(matrix_db, "reviewer", "task.members.manage", True)
    reviewer = await _member(account_db, task.id, "reviewer")

    data = await _detail(account_db, reviewer, task.id)

    assert (data.status, data.annotation_stage) == ("waiting_iaa_confirmation", "dry_run")
    assert _viewer(data) == {
        "roles": ["reviewer"],
        "canEditSettings": False,
        "canManageMembers": False,
        "canManageLifecycle": False,
        "canViewDataset": False,
        "canReplaceDataset": False,
    }


async def test_a_leader_who_also_reviews_gets_both_roles_in_order(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 同一人有多個角色取聯集 (roles follow the matrix column order)."""
    task = await _task(account_db)
    both = await _member(account_db, task.id, "reviewer", "project_leader")

    data = await _detail(account_db, both, task.id)

    assert _viewer(data) == {
        "roles": ["project_leader", "reviewer"],
        "canEditSettings": True,
        "canManageMembers": True,
        "canManageLifecycle": True,
        "canViewDataset": True,
        "canReplaceDataset": True,
    }


async def test_closing_the_leader_edit_and_members_cells_turns_both_off(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 專案負責人那幾格被關掉時布林回否."""
    task = await _task(account_db)
    leader = await _member(account_db, task.id, "project_leader")
    await set_task_cell(matrix_db, "project_leader", "task.detail.edit", False)
    await set_task_cell(matrix_db, "project_leader", "task.members.manage", False)

    data = await _detail(account_db, leader, task.id)

    assert _viewer(data) == {
        "roles": ["project_leader"],
        "canEditSettings": False,
        "canManageMembers": False,
        "canManageLifecycle": True,
        "canViewDataset": False,
        "canReplaceDataset": False,
    }


@pytest.mark.parametrize("status", ["draft", "dry_run_in_progress", "official_run_in_progress"])
async def test_the_lifecycle_boolean_is_whether_the_caller_leads_the_task(
    account_db: AsyncSession, matrix_db: AsyncEngine, status: TaskStatus
) -> None:
    """Scenario: 推進的布林看是不是專案負責人."""
    task = await _task(account_db, status)
    leader = await _member(account_db, task.id, "project_leader")
    reviewer = await _member(account_db, task.id, "reviewer")

    assert (await _detail(account_db, leader, task.id)).viewer.can_manage_lifecycle is True
    assert (await _detail(account_db, reviewer, task.id)).viewer.can_manage_lifecycle is False


async def test_the_current_round_is_the_latest_of_the_current_cycle(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """The rounds of a closed cycle and of another task never count."""
    task = await _task(account_db, "waiting_iaa_confirmation")
    other = await add_task(account_db, created_by=task.created_by_user_id)
    leader = await _member(account_db, task.id, "project_leader")
    for _ in range(3):
        await add_trial_round(account_db, other.id)

    async def round_no() -> int | None:
        return (await _detail(account_db, leader, task.id)).current_round_no

    seen = [await round_no()]
    for _ in range(2):
        await add_trial_round(account_db, task.id, ended=True)
        seen.append(await round_no())
    await close_current_cycle(account_db, task.id)
    seen.append(await round_no())
    await add_trial_round(account_db, task.id)
    seen.append(await round_no())

    assert seen == [None, 1, 2, None, 1]


async def test_a_task_archived_after_the_grant_is_not_found(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    task = await _task(account_db)
    leader = await _member(account_db, task.id, "project_leader")
    grant = await _grant(account_db, leader, task.id)
    await account_db.execute(
        update(Task)
        .where(Task.id == task.id)
        .values(archived_at=utc_now(), archived_by_user_id=leader.id)
    )
    await account_db.commit()
    service = TaskDetailService(account_db, authorizer=_authorizer(AdminPermissionMatrixProvider()))

    with pytest.raises(NotFoundError):
        await service.get(grant)


async def test_a_failed_cell_read_is_passed_on_instead_of_false(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 讀矩陣失敗時不回假的否 (the service half)."""
    task = await _task(account_db)
    leader = await _member(account_db, task.id, "project_leader")
    grant = await _grant(account_db, leader, task.id)
    failing = EditCellReadFails()

    with pytest.raises(OperationalError):
        await TaskDetailService(account_db, authorizer=_authorizer(failing)).get(grant)
    assert failing.failed == 1
