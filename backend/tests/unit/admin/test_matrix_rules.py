"""Unit tests for ``app.modules.admin.service.matrix_rules`` (role-settings design D2, D5, D6).

The rules are pure functions over ``app.core.permissions``: the display order shared by
every list the role settings endpoints return, the five rejection conditions of a save,
whether a stored matrix can be trusted (clarification T5), and the cells a save changes.
"""

from collections.abc import Callable
from dataclasses import dataclass

import pytest

from app.core.permissions import (
    PERMISSION_REGISTRY,
    SYSTEM_ROLES,
    TASK_ROLES,
    PermissionKey,
    applicable_cells,
)
from app.modules.admin.service.matrix_rules import (
    CellChange,
    InvalidCell,
    StoredCell,
    check_stored,
    check_submission,
    diff_cells,
    display_order,
    ordered_keys,
)

SECTIONS = ("account", "dashboard", "task_management", "annotation", "dataset", "admin")
ROLES = (*SYSTEM_ROLES, *TASK_ROLES)


@dataclass(frozen=True)
class Cell:
    role_key: str
    permission_key: str
    allowed: bool


def _initial() -> list[Cell]:
    return [Cell(c.role_key, c.key.value, c.allowed) for c in applicable_cells()]


def _stored() -> list[StoredCell]:
    return [StoredCell(c.layer, c.role_key, c.key.value, c.allowed) for c in applicable_cells()]


def _without(cells: list[Cell], role: str, key: str) -> list[Cell]:
    return [c for c in cells if (c.role_key, c.permission_key) != (role, key)]


def _set(cells: list[Cell], role: str, key: str, allowed: bool) -> list[Cell]:
    return [
        Cell(role, key, allowed) if (c.role_key, c.permission_key) == (role, key) else c
        for c in cells
    ]


def _invalid(cells: list[Cell]) -> list[tuple[str, str, str]]:
    return [(i.role_key, i.permission_key, i.reason) for i in check_submission(cells).invalid]


# --- display order ---------------------------------------------------------------------


def test_keys_are_ordered_by_section_then_registry_order() -> None:
    keys = [spec.key.value for spec in ordered_keys()]

    assert len(keys) == 24
    sections = [PERMISSION_REGISTRY[spec.key].section for spec in ordered_keys()]
    assert sections == sorted(sections, key=SECTIONS.index)
    registry = [key.value for key in PERMISSION_REGISTRY]
    for section in SECTIONS:
        in_section = [k for k in keys if PERMISSION_REGISTRY[_key(k)].section == section]
        assert in_section == [
            k for k in registry if PERMISSION_REGISTRY[_key(k)].section == section
        ]
    assert keys[:7] == [
        "account.profile.view",
        "account.profile.edit",
        "dashboard.view",
        "task.list.view",
        "task.create",
        "task.detail.view",
        "task.detail.edit",
    ]


def _key(value: str) -> PermissionKey:
    return PermissionKey(value)


def test_cells_of_one_key_follow_the_role_columns() -> None:
    orders = [display_order(role, "task.detail.view") for role in reversed(ROLES)]

    assert sorted(orders) == [display_order(role, "task.detail.view") for role in ROLES]


def test_a_key_outside_the_whitelist_sorts_after_every_known_key() -> None:
    unknown = display_order("user", "legacy.removed.view")

    assert all(
        unknown > display_order(role, key.value) for role in ROLES for key in PERMISSION_REGISTRY
    )
    assert display_order("annotator", "zzz.view") == display_order("user", "aaa.view")


# --- check_submission ---------------------------------------------------------------------


def test_the_initial_matrix_passes_and_is_returned_as_cells() -> None:
    check = check_submission(_initial())

    assert check.invalid == ()
    assert len(check.cells) == 62
    assert check.cells[("reviewer", "dataset.export")] is False


def test_an_unknown_key_is_named_last_in_submission_order() -> None:
    cells = [
        Cell("reviewer", "zeta.view", True),
        *_initial(),
        Cell("user", "alpha.view", False),
    ]
    cells = _set(cells, "super_admin", "admin.role_settings.view", False)

    assert _invalid(cells) == [
        ("super_admin", "admin.role_settings.view", "fixed_cell"),
        ("reviewer", "zeta.view", "unknown_key"),
        ("user", "alpha.view", "unknown_key"),
    ]


@pytest.mark.parametrize(
    ("role", "key"),
    [("user", "task.detail.view"), ("annotator", "dashboard.view")],
)
def test_a_cell_across_layers_is_named(role: str, key: str) -> None:
    assert _invalid([*_initial(), Cell(role, key, True)]) == [(role, key, "cross_layer")]


def test_a_repeated_cell_is_named_once() -> None:
    cells = [
        *_initial(),
        Cell("project_leader", "annotation.review", True),
        Cell("project_leader", "annotation.review", False),
    ]

    assert _invalid(cells) == [("project_leader", "annotation.review", "duplicate")]


def test_a_missing_cell_of_an_enabled_key_is_named() -> None:
    cells = _without(_initial(), "annotator", "task.detail.view")

    assert _invalid(cells) == [("annotator", "task.detail.view", "missing")]


def test_missing_cells_of_a_pending_key_are_not_missing() -> None:
    cells = [c for c in _initial() if c.permission_key != "task.lifecycle.manage"]
    cells = [c for c in cells if c.permission_key != "admin.platform_overview.view"]

    check = check_submission(cells)

    assert check.invalid == ()
    assert len(check.cells) == 57


@pytest.mark.parametrize(
    ("role", "key", "value"),
    [
        ("super_admin", "admin.role_settings.view", False),
        ("user", "admin.user_management.view", True),
        ("user", "dashboard.view", False),
    ],
)
def test_a_fixed_cell_with_another_value_is_named(role: str, key: str, value: bool) -> None:
    assert _invalid(_set(_initial(), role, key, value)) == [(role, key, "fixed_cell")]


def test_three_missing_cells_are_named_in_display_order() -> None:
    cells = _initial()
    for role, key in (
        ("annotator", "task.detail.edit"),
        ("reviewer", "task.detail.edit"),
        ("annotator", "task.detail.view"),
    ):
        cells = _without(cells, role, key)

    assert _invalid(cells) == [
        ("annotator", "task.detail.view", "missing"),
        ("reviewer", "task.detail.edit", "missing"),
        ("annotator", "task.detail.edit", "missing"),
    ]


def test_an_invalid_cell_is_a_value_object() -> None:
    (invalid,) = check_submission(_without(_initial(), "user", "task.create")).invalid

    assert invalid == InvalidCell("user", "task.create", "missing")


# --- check_stored ---------------------------------------------------------------------


def test_the_initial_stored_matrix_is_trusted() -> None:
    check = check_stored(_stored())

    assert check.trusted()
    assert len(check.cells) == 62


def test_missing_rows_of_a_pending_key_stay_trusted() -> None:
    rows = [r for r in _stored() if r.permission_key != "task.delete"]

    assert check_stored(rows).trusted()


@pytest.mark.parametrize(
    ("change", "counter"),
    [
        (
            lambda rows: [*rows, StoredCell("system", "user", "legacy.removed.view", True)],
            "unknown_keys",
        ),
        (
            lambda rows: [
                StoredCell(r.role_type, r.role_key, r.permission_key, False)
                if (r.role_key, r.permission_key) == ("super_admin", "admin.user_management.view")
                else r
                for r in rows
            ],
            "fixed_violations",
        ),
        (
            lambda rows: [
                r
                for r in rows
                if (r.role_key, r.permission_key) != ("reviewer", "task.detail.view")
            ],
            "missing",
        ),
        (lambda rows: [*rows, StoredCell("system", "user", "task.detail.view", True)], "misplaced"),
        (lambda rows: [*rows, StoredCell("task", "guest", "task.detail.view", True)], "misplaced"),
        (
            lambda rows: [*rows, StoredCell("system", "reviewer", "dataset.export", True)],
            "misplaced",
        ),
    ],
    ids=[
        "unknown key",
        "fixed value",
        "missing",
        "cross layer",
        "unknown role",
        "role of other layer",
    ],
)
def test_each_kind_of_damage_makes_the_stored_matrix_untrusted(
    change: Callable[[list[StoredCell]], list[StoredCell]], counter: str
) -> None:
    check = check_stored(change(_stored()))

    assert not check.trusted()
    counts = {
        "unknown_keys": check.unknown_keys,
        "fixed_violations": check.fixed_violations,
        "missing": check.missing,
        "misplaced": check.misplaced,
    }
    assert counts == {name: int(name == counter) for name in counts}


# --- diff_cells ---------------------------------------------------------------------


def test_only_changed_cells_are_listed_in_display_order() -> None:
    stored = check_stored(_stored()).cells
    submitted = dict(stored)
    submitted[("project_leader", "annotation.review")] = True
    submitted[("user", "task.create")] = False

    assert diff_cells(stored, submitted) == (
        CellChange("user", "task.create", True, False),
        CellChange("project_leader", "annotation.review", False, True),
    )


def test_an_unchanged_submission_has_no_difference() -> None:
    stored = check_stored(_stored()).cells

    assert diff_cells(stored, dict(stored)) == ()
