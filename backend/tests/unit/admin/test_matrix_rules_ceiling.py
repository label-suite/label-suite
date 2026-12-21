"""Unit tests for the matrix rules on the 26 task-layer cells outside the PRD ceiling.

A cell outside the ceiling is a fixed cell: a submission that turns it on is refused as
``fixed_cell`` and a stored row holding it on counts as one fixed violation. The project
leader reviewing as a reviewer is inside the ceiling and may be turned on.
"""

from dataclasses import dataclass

import pytest

from app.core.permissions import PERMISSION_REGISTRY, applicable_cells
from app.modules.admin.service.matrix_rules import StoredCell, check_stored, check_submission

OUTSIDE = sorted(
    (role, str(key))
    for key, spec in PERMISSION_REGISTRY.items()
    if spec.layer == "task"
    for role, inside in spec.ceiling.items()
    if not inside
)


@dataclass(frozen=True)
class Cell:
    role_key: str
    permission_key: str
    allowed: bool


def _submitted(role: str, key: str, allowed: bool) -> list[Cell]:
    return [
        Cell(
            c.role_key,
            c.key.value,
            allowed if (c.role_key, c.key.value) == (role, key) else c.allowed,
        )
        for c in applicable_cells()
    ]


def _stored(role: str, key: str, allowed: bool) -> list[StoredCell]:
    return [
        StoredCell(
            c.layer,
            c.role_key,
            c.key.value,
            allowed if (c.role_key, c.key.value) == (role, key) else c.allowed,
        )
        for c in applicable_cells()
    ]


def test_there_are_26_cells_outside_the_ceiling() -> None:
    assert len(OUTSIDE) == 26


@pytest.mark.parametrize(
    "key", ["dataset.stats.view", "dataset.quality.view", "dataset.ingestion.view"]
)
def test_the_reviewer_dataset_cells_are_outside_the_ceiling(key: str) -> None:
    assert ("reviewer", key) in OUTSIDE
    assert ("project_leader", key) not in OUTSIDE


@pytest.mark.parametrize(("role", "key"), OUTSIDE)
def test_a_cell_outside_the_ceiling_submitted_on_is_a_fixed_cell(role: str, key: str) -> None:
    invalid = check_submission(_submitted(role, key, True)).invalid

    assert [(i.role_key, i.permission_key, i.reason) for i in invalid] == [
        (role, key, "fixed_cell")
    ]


@pytest.mark.parametrize(("role", "key"), OUTSIDE)
def test_a_cell_outside_the_ceiling_stored_on_is_one_fixed_violation(role: str, key: str) -> None:
    check = check_stored(_stored(role, key, True))

    assert not check.trusted()
    assert check.fixed_violations == 1
    assert (check.unknown_keys, check.missing, check.misplaced) == (0, 0, 0)


def test_the_leader_reviewing_as_reviewer_may_be_submitted_on() -> None:
    check = check_submission(_submitted("project_leader", "annotation.review", True))

    assert check.invalid == ()
    assert check.cells[("project_leader", "annotation.review")] is True


def test_the_leader_reviewing_as_reviewer_stored_on_is_trusted() -> None:
    assert check_stored(_stored("project_leader", "annotation.review", True)).trusted()
