"""The cross-module imports the independence contract lets through (ADR-003 D12).

backend-code-boundaries: role settings' change history (#729) and the task settings (#764)
read actor names through ``account_service.actor_names``, and task member management (#766)
reads accounts through its member functions, so ``admin.service.operation_log``,
``task.service.settings`` and ``task.service.member_directory`` may import
``account.service`` and nothing else may. Each test runs the real contracts on a sample tree
built by ``build_tree``, which already holds the exempt import.
"""

from pathlib import Path

import pytest

from tests.unit.import_tree import INDEPENDENCE, build_tree, run_lint_imports, write


def test_the_operation_log_reading_actor_names_passes(tmp_path: Path) -> None:
    build_tree(tmp_path)

    result = run_lint_imports(tmp_path)

    assert result.returncode == 0, result.stdout
    assert (tmp_path / "app/modules/admin/service/operation_log.py").read_text() == (
        "import app.modules.account.service as account_service\n"
    )


@pytest.mark.parametrize(
    ("module", "imported"),
    [
        ("role_settings", "app.modules.account.service"),
        ("operation_log", "app.modules.account.repository"),
    ],
)
def test_any_other_cross_module_import_still_fails(
    tmp_path: Path, module: str, imported: str
) -> None:
    build_tree(tmp_path)
    path = tmp_path / f"app/modules/admin/service/{module}.py"
    existing = path.read_text() if path.exists() else ""
    write(tmp_path, f"app/modules/admin/service/{module}.py", f"{existing}import {imported}\n")

    result = run_lint_imports(tmp_path)

    assert result.returncode != 0
    assert f"{INDEPENDENCE} BROKEN" in result.stdout


@pytest.mark.parametrize(
    ("relative", "imported"),
    [
        ("app/modules/task/service/task_create.py", "app.modules.dataset.repository"),
        ("app/modules/task/service/publication.py", "app.modules.dataset.service"),
        ("app/modules/dataset/service/importing.py", "app.modules.task"),
    ],
    ids=["past-the-public-interface", "a-service-without-exemption", "the-other-way-round"],
)
def test_a_task_reaches_a_dataset_only_through_its_public_interface(
    tmp_path: Path, relative: str, imported: str
) -> None:
    """Scenario: 任務只能經資料集的公開介面使用它."""
    build_tree(tmp_path)
    path = tmp_path / relative
    existing = path.read_text() if path.exists() else ""
    write(tmp_path, relative, f"{existing}import {imported}\n")

    result = run_lint_imports(tmp_path)

    assert result.returncode != 0
    assert f"{INDEPENDENCE} BROKEN" in result.stdout
