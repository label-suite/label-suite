"""Unit tests that the data-fix migration's cell list matches the PRD ceiling.

The revision that resets the task-layer cells outside the ceiling carries its own literal
list, ``TASK_CELLS_OUTSIDE_CEILING``, because a deployed migration must not depend on
application code that keeps changing (role-ceiling-fixed-cells design D4). This test reads
that literal with ``ast``, without importing the migration, and compares it with the cells
the permission registry puts outside the ceiling. A later change to the ceiling turns this
test red; the fix is a new data-fix revision, never an edit to this deployed one.
"""

import ast
from pathlib import Path

import pytest

from app.core.permissions import PERMISSION_REGISTRY

VERSIONS_DIR = Path(__file__).resolve().parents[2] / "alembic" / "versions"
CEILING_MIGRATION = VERSIONS_DIR / "20261211_0410_62c090bfe99d_reset_task_cells_outside_ceiling.py"
LIST_NAME = "TASK_CELLS_OUTSIDE_CEILING"


def _migration_cells() -> list[tuple[str, str]]:
    tree = ast.parse(CEILING_MIGRATION.read_text(encoding="utf-8"))
    for statement in tree.body:
        if (
            isinstance(statement, ast.AnnAssign)
            and isinstance(statement.target, ast.Name)
            and statement.target.id == LIST_NAME
            and statement.value is not None
        ):
            value = ast.literal_eval(statement.value)
            assert isinstance(value, tuple), f"{LIST_NAME} is not a tuple literal"
            return [(role, key) for role, key in value]
    pytest.fail(f"no annotated module-level assignment of {LIST_NAME}")


def _registry_outside() -> set[tuple[str, str]]:
    return {
        (role, key.value)
        for key, spec in PERMISSION_REGISTRY.items()
        if spec.layer == "task"
        for role, inside in spec.ceiling.items()
        if not inside
    }


def test_the_migration_list_is_the_registry_cells_outside_the_ceiling() -> None:
    cells = _migration_cells()

    assert set(cells) == _registry_outside()


def test_the_migration_list_has_23_cells_and_no_duplicate() -> None:
    cells = _migration_cells()

    assert len(cells) == 23
    assert len(set(cells)) == len(cells)
