"""Unit tests for ``Authorizer.task_cells`` and ``TaskCells.allows`` (task-layer-authz design D4).

``task_cells`` reads one task-layer key's cells for the three task roles once; the caller
then decides each task with ``allows`` and the roles it already read. ``allows`` follows
step 3's cell rule (union, acting role, missing row, missing version, PRD ceiling) but
answers ``False`` instead of refusing. A key that is unknown, pending or platform-layer
reads nothing and is always ``False``; a provider that fails is passed on unchanged.
"""

from typing import cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import Authorizer, MatrixLookup, TaskCells
from app.core.permissions import PermissionKey, PermissionLayer, TaskRole
from tests.support.authz import FakePermissionMatrixProvider

DB = cast(AsyncSession, object())
K = PermissionKey
VIEW = K.TASK_DETAIL_VIEW


class MatrixUnavailableError(Exception):
    """What a provider raises when the database cannot be read."""


class FailingMatrix:
    """A ``PermissionMatrixProvider`` whose every lookup fails."""

    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        raise MatrixUnavailableError


async def _cells(
    key: PermissionKey = VIEW, matrix: FakePermissionMatrixProvider | None = None
) -> TaskCells:
    return await Authorizer(matrix or FakePermissionMatrixProvider()).task_cells(key, DB)


def _roles(*roles: TaskRole) -> frozenset[TaskRole]:
    return frozenset(roles)


async def test_one_lookup_reads_the_three_task_roles_of_the_key() -> None:
    matrix = FakePermissionMatrixProvider()

    await _cells(VIEW, matrix)

    assert matrix.calls == [("task", "task.detail.view", frozenset(_roles(
        "project_leader", "reviewer", "annotator"
    )))]  # fmt: skip


async def test_no_effective_role_is_false() -> None:
    assert (await _cells()).allows(frozenset()) is False


async def test_a_role_on_inside_the_ceiling_is_true() -> None:
    cells = await _cells()

    assert cells.allows(_roles("project_leader")) is True
    assert cells.allows(_roles("reviewer")) is True
    assert cells.allows(_roles("annotator")) is False


async def test_the_union_passes_when_one_role_passes() -> None:
    assert (await _cells()).allows(_roles("reviewer", "annotator")) is True


async def test_the_acting_role_alone_decides() -> None:
    cells = await _cells()
    roles = _roles("reviewer", "annotator")

    assert cells.allows(roles, acting_role="reviewer") is True
    assert cells.allows(roles, acting_role="annotator") is False


async def test_an_acting_role_the_caller_does_not_hold_is_false() -> None:
    cells = await _cells()

    assert cells.allows(_roles("reviewer"), acting_role="project_leader") is False


async def test_a_missing_version_row_is_false() -> None:
    cells = await _cells(VIEW, FakePermissionMatrixProvider(version=None))

    assert cells.allows(_roles("project_leader")) is False


async def test_a_missing_cell_of_any_effective_role_is_false() -> None:
    matrix = FakePermissionMatrixProvider()
    matrix.remove("task", "annotator", "task.detail.view")
    cells = await _cells(VIEW, matrix)

    assert cells.allows(_roles("reviewer", "annotator")) is False
    assert cells.allows(_roles("reviewer")) is True


async def test_an_outside_cell_stored_as_on_is_false() -> None:
    matrix = FakePermissionMatrixProvider()
    matrix.set("task", "annotator", "task.detail.view", True)
    cells = await _cells(VIEW, matrix)

    assert cells.allows(_roles("annotator")) is False


async def test_an_inside_cell_turned_on_is_true() -> None:
    matrix = FakePermissionMatrixProvider()
    matrix.set("task", "project_leader", "annotation.review", True)
    cells = await _cells(K.ANNOTATION_REVIEW, matrix)

    assert cells.allows(_roles("project_leader")) is True


@pytest.mark.parametrize(
    "key",
    [
        cast(PermissionKey, "task.unknown.view"),
        K.TASK_DELETE,
        K.TASK_LIST_VIEW,
    ],
    ids=["outside-whitelist", "pending", "platform-layer"],
)
async def test_a_key_that_cannot_be_granted_reads_nothing_and_is_always_false(
    key: PermissionKey,
) -> None:
    matrix = FakePermissionMatrixProvider()

    cells = await _cells(key, matrix)

    assert matrix.calls == []
    for roles in (_roles("project_leader"), _roles("project_leader", "reviewer", "annotator")):
        assert cells.allows(roles) is False


async def test_a_failing_provider_is_passed_on_unchanged() -> None:
    """Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否 (the matrix half)."""
    authorizer = Authorizer(FailingMatrix())

    with pytest.raises(MatrixUnavailableError):
        await authorizer.task_cells(VIEW, DB)


async def test_the_report_cannot_be_changed_after_it_is_read() -> None:
    cells = await _cells()

    with pytest.raises(AttributeError):
        cells.version = 2  # type: ignore[misc]
    with pytest.raises(TypeError):
        cells.cells["annotator"] = True  # type: ignore[index]
