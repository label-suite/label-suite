"""Unit tests for the PRD ceiling in step 3 (task-layer-authz design D2; clarification Q1, Q2).

Step 3 takes the intersection of the stored cell and ``PermissionSpec.ceiling``: a cell
outside the ceiling is off whatever the matrix stores, so opening it in role settings or
editing the database grants nothing, and ``TaskCells.allows`` reports such a cell as
closed. The matrix is ``FakePermissionMatrixProvider`` with the outside cell stored as on;
the membership is ``FakeTaskMembershipReader``. The 15 outside cells of enabled keys are
listed by hand from spec 06-02 §固定格不能改 第 6 條.
"""

import uuid
from typing import cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import Authorizer, PermissionDeniedError
from app.core.permissions import PermissionKey, TaskRole
from tests.support.authz import FakePermissionMatrixProvider, FakeTaskMembershipReader

DB = cast(AsyncSession, object())
TASK_T = uuid.UUID("77777777-7777-4777-8777-777777777777")
K = PermissionKey

ENABLED_OUTSIDE_CEILING: list[tuple[TaskRole, str]] = [
    ("annotator", "task.detail.view"),
    ("reviewer", "task.detail.edit"),
    ("annotator", "task.detail.edit"),
    ("reviewer", "task.members.manage"),
    ("annotator", "task.members.manage"),
    ("project_leader", "annotation.annotate"),
    ("reviewer", "annotation.annotate"),
    ("annotator", "annotation.review"),
    ("annotator", "dataset.stats.view"),
    ("annotator", "dataset.quality.view"),
    ("reviewer", "dataset.export"),
    ("annotator", "dataset.export"),
    ("annotator", "dataset.ingestion.view"),
    ("reviewer", "dataset.ingestion.create"),
    ("annotator", "dataset.ingestion.create"),
]


def _member(
    *roles: TaskRole, system_role: str = "user"
) -> tuple[Principal, Authorizer, FakePermissionMatrixProvider]:
    principal = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role=system_role)
    reader = FakeTaskMembershipReader()
    reader.grant(TASK_T, principal.user_id, *roles)
    matrix = FakePermissionMatrixProvider()
    return principal, Authorizer(matrix, reader), matrix


def test_the_list_holds_the_15_outside_cells_of_enabled_keys() -> None:
    assert len(set(ENABLED_OUTSIDE_CEILING)) == 15


@pytest.mark.parametrize(("role", "key"), ENABLED_OUTSIDE_CEILING)
async def test_an_outside_cell_stored_as_on_is_still_refused(role: TaskRole, key: str) -> None:
    principal, authorizer, matrix = _member(role)
    matrix.set("task", role, key, True)

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(principal, PermissionKey(key), DB, task_id=TASK_T)


@pytest.mark.parametrize(("role", "key"), ENABLED_OUTSIDE_CEILING)
async def test_an_outside_cell_stored_as_on_is_reported_closed(role: TaskRole, key: str) -> None:
    _, authorizer, matrix = _member(role)
    matrix.set("task", role, key, True)

    cells = await authorizer.task_cells(PermissionKey(key), DB)

    assert cells.allows(frozenset({role})) is False
    assert cells.allows(frozenset({role}), acting_role=role) is False


@pytest.mark.parametrize(("role", "key"), ENABLED_OUTSIDE_CEILING)
async def test_an_outside_cell_is_refused_for_the_acting_role_too(role: TaskRole, key: str) -> None:
    principal, authorizer, matrix = _member(role)
    matrix.set("task", role, key, True)

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(
            principal, PermissionKey(key), DB, task_id=TASK_T, acting_role=role
        )


async def test_an_annotator_with_the_detail_cell_stored_on_is_refused() -> None:
    """Scenario: 存檔被改壞時授權仍把上限外的格當關 (step 3 on a stand-in matrix)."""
    principal, authorizer, matrix = _member("annotator")
    matrix.set("task", "annotator", "task.detail.view", True)

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(principal, K.TASK_DETAIL_VIEW, DB, task_id=TASK_T)
    grant = await authorizer.authorize(principal, K.ANNOTATION_ANNOTATE, DB, task_id=TASK_T)
    assert grant.effective_roles == frozenset({"annotator"})


async def test_the_union_does_not_pass_on_an_outside_cell_alone() -> None:
    """Scenario: 聯集不因上限外的格而放行."""
    principal, authorizer, matrix = _member("reviewer", "annotator")
    matrix.set("task", "annotator", "task.detail.edit", True)

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(principal, K.TASK_DETAIL_EDIT, DB, task_id=TASK_T)


async def test_the_union_passes_when_an_inside_cell_is_on() -> None:
    principal, authorizer, matrix = _member("reviewer", "annotator")
    matrix.set("task", "annotator", "task.detail.view", True)

    grant = await authorizer.authorize(principal, K.TASK_DETAIL_VIEW, DB, task_id=TASK_T)

    assert grant.effective_roles == frozenset({"reviewer", "annotator"})


async def test_the_leader_reviewing_as_reviewer_passes_once_the_cell_is_on() -> None:
    """Scenario: 專案負責人的以審核員身分審核打開就生效 (on a stand-in matrix)."""
    principal, authorizer, matrix = _member("project_leader")

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(principal, K.ANNOTATION_REVIEW, DB, task_id=TASK_T)
    matrix.set("task", "project_leader", "annotation.review", True)
    grant = await authorizer.authorize(principal, K.ANNOTATION_REVIEW, DB, task_id=TASK_T)

    assert grant.effective_roles == frozenset({"project_leader"})


async def test_a_platform_member_admin_cell_stored_on_stays_closed() -> None:
    principal, authorizer, matrix = _member()
    matrix.set("system", "user", "admin.user_management.view", True)

    with pytest.raises(PermissionDeniedError):
        await authorizer.authorize(principal, K.ADMIN_USER_MANAGEMENT_VIEW, DB)
    assert await authorizer.allows_system_role(K.ADMIN_USER_MANAGEMENT_VIEW, "user", DB) is False
