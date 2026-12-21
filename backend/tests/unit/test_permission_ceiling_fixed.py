"""Unit tests for the task-layer fixed cells derived from the PRD ceiling.

Spec ``role-permission-matrix`` Scenario: 白名單把上限外的 26 個任務層格記為固定關. A
task-layer cell outside the ceiling is fixed off; a cell inside it is never fixed, so the
project leader reviewing as a reviewer stays changeable.
"""

from app.core.permissions import PERMISSION_REGISTRY, PermissionKey


def _task_specs() -> list[tuple[str, dict[str, bool], dict[str, bool]]]:
    return [
        (str(key), dict(spec.fixed), dict(spec.ceiling))
        for key, spec in PERMISSION_REGISTRY.items()
        if spec.layer == "task"
    ]


def test_the_task_fixed_cells_are_exactly_the_cells_outside_the_ceiling() -> None:
    """白名單把上限外的 26 個任務層格記為固定關."""
    fixed = {(role, key) for key, spec_fixed, _ in _task_specs() for role in spec_fixed}
    outside = {
        (role, key)
        for key, _, ceiling in _task_specs()
        for role, inside in ceiling.items()
        if not inside
    }

    assert fixed == outside
    assert len(fixed) == 26


def test_every_task_fixed_cell_is_fixed_off() -> None:
    values = {value for _, spec_fixed, _ in _task_specs() for value in spec_fixed.values()}

    assert values == {False}


def test_the_leader_reviewing_as_reviewer_is_not_fixed() -> None:
    spec = PERMISSION_REGISTRY[PermissionKey.ANNOTATION_REVIEW]

    assert "project_leader" not in spec.fixed
    assert dict(spec.fixed) == {"annotator": False}


def test_the_reviewer_dataset_cells_are_fixed_off_and_the_leader_cells_are_not() -> None:
    """審核員的資料集三格固定關閉；專案負責人的同三格不在固定格內."""
    for key in (
        PermissionKey.DATASET_STATS_VIEW,
        PermissionKey.DATASET_QUALITY_VIEW,
        PermissionKey.DATASET_INGESTION_VIEW,
    ):
        spec = PERMISSION_REGISTRY[key]

        assert spec.fixed.get("reviewer") is False
        assert spec.ceiling["reviewer"] is False
        assert spec.initial["reviewer"] is False
        assert "project_leader" not in spec.fixed
        assert spec.ceiling["project_leader"] is True
        assert spec.initial["project_leader"] is True
