"""Unit tests that the data-fix migrations' cell lists together match the PRD ceiling.

Each revision that resets task-layer cells outside the ceiling carries its own literal
list, because a deployed migration must not depend on application code that keeps changing
(role-ceiling-fixed-cells design D4): ``TASK_CELLS_OUTSIDE_CEILING`` holds the first 23
cells, and ``REVIEWER_DATASET_CELLS`` the reviewer's three dataset cells that later moved
outside the ceiling (sidebar-task-role-disable design D2). This test reads both literals
with ``ast``, without importing the migrations, and compares their union with the cells
the permission registry puts outside the ceiling. A later change to the ceiling turns this
test red; the fix is a new data-fix revision, never an edit to a deployed one.
"""

import ast
from pathlib import Path

import pytest

from app.core.permissions import PERMISSION_REGISTRY

VERSIONS_DIR = Path(__file__).resolve().parents[2] / "alembic" / "versions"
CEILING_MIGRATION = VERSIONS_DIR / "20261211_0410_62c090bfe99d_reset_task_cells_outside_ceiling.py"
LIST_NAME = "TASK_CELLS_OUTSIDE_CEILING"
REVIEWER_MIGRATION = VERSIONS_DIR / "20261221_2330_cb38db9c3dd0_reset_reviewer_dataset_cells.py"
REVIEWER_LIST_NAME = "REVIEWER_DATASET_CELLS"


def _literal_cells(path: Path, name: str) -> list[tuple[str, str]]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for statement in tree.body:
        if (
            isinstance(statement, ast.AnnAssign)
            and isinstance(statement.target, ast.Name)
            and statement.target.id == name
            and statement.value is not None
        ):
            value = ast.literal_eval(statement.value)
            assert isinstance(value, tuple), f"{name} is not a tuple literal"
            return [(role, key) for role, key in value]
    pytest.fail(f"no annotated module-level assignment of {name} in {path.name}")


def _migration_cells() -> list[tuple[str, str]]:
    return _literal_cells(CEILING_MIGRATION, LIST_NAME)


def _reviewer_cells() -> list[tuple[str, str]]:
    return _literal_cells(REVIEWER_MIGRATION, REVIEWER_LIST_NAME)


def _registry_outside() -> set[tuple[str, str]]:
    return {
        (role, key.value)
        for key, spec in PERMISSION_REGISTRY.items()
        if spec.layer == "task"
        for role, inside in spec.ceiling.items()
        if not inside
    }


def test_the_two_migration_lists_together_are_the_registry_cells_outside_the_ceiling() -> None:
    cells = set(_migration_cells()) | set(_reviewer_cells())

    assert cells == _registry_outside()
    assert len(cells) == 26


def test_the_two_migration_lists_do_not_overlap() -> None:
    assert set(_migration_cells()).isdisjoint(_reviewer_cells())


def test_the_first_migration_list_has_23_cells_and_no_duplicate() -> None:
    cells = _migration_cells()

    assert len(cells) == 23
    assert len(set(cells)) == len(cells)


def test_the_reviewer_migration_list_has_3_cells_and_no_duplicate() -> None:
    cells = _reviewer_cells()

    assert len(cells) == 3
    assert len(set(cells)) == len(cells)
