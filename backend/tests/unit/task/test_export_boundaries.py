"""The exports know neither output types nor settings nor answers (Hard Rules 5, 6; 8.2).

The files that keep an export are read as source: what they import from the task module is on a
short list, and none of them decides anything by the format. Another module's work belongs to
whoever makes the content.
"""

import ast
from pathlib import Path

import pytest

TASK = Path(__file__).resolve().parents[3] / "app" / "modules" / "task"
FILES = sorted(
    [
        *TASK.glob("export_*.py"),
        *TASK.glob("*/export*.py"),
        TASK / "router" / "file_response.py",
    ]
)
RULES = TASK / "export_rules.py"

MODELS = {"Task", "TaskExport", "TaskExportRun", "TaskMembership"}
"""The tables of the exports, and those that say whether one is revoked."""

SHARED = {"app.modules.task.errors", "app.modules.task.router.common"}
FORMAT = "export_format"


def _own(name: str) -> bool:
    """Whether a module or a name belongs to the exports."""
    last = name.rpartition(".")[2]
    return "export" in last.lower() or last == "file_response"


def _violations(source: str, *, is_rules: bool = False) -> list[str]:
    """Return the imports and the comparisons that do not belong into a file of the exports."""
    found: list[str] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            found += [each.name for each in node.names if each.name.startswith("app.modules")]
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if not module.startswith("app.modules") and not node.level:
                continue
            if module in SHARED or _own(module):
                continue
            found += [
                f"{module}.{each.name}"
                for each in node.names
                if not (module == "app.modules.task.models" and each.name in MODELS)
                and not (module.startswith("app.modules.task.") and _is_export_name(each.name))
            ]
        elif isinstance(node, ast.Compare | ast.Match) and not is_rules:
            subject = node.subject if isinstance(node, ast.Match) else node
            if any(FORMAT in _name_of(each) for each in ast.walk(subject)):
                found.append(f"line {node.lineno} compares the format")
    return found


def _is_export_name(name: str) -> bool:
    return "export" in name.lower() or name in {"StoppedFile", "MAX_CONCURRENT_VERIFICATIONS"}


def _name_of(node: ast.AST) -> str:
    if isinstance(node, ast.Attribute):
        return node.attr
    return node.id if isinstance(node, ast.Name) else ""


def test_the_files_of_the_exports_are_found() -> None:
    names = {path.relative_to(TASK).as_posix() for path in FILES}

    assert {
        "export_files.py",
        "export_rules.py",
        "models/exports.py",
        "repository/export_cleanup.py",
        "repository/export_conditions.py",
        "repository/exports.py",
        "router/exports.py",
        "router/file_response.py",
        "service/export_cleanup.py",
        "service/export_download.py",
        "service/export_storing.py",
        "service/export_worker.py",
        "service/exports.py",
    } == names


@pytest.mark.parametrize("path", FILES, ids=lambda path: path.relative_to(TASK).as_posix())
def test_a_file_of_the_exports_keeps_to_its_own(path: Path) -> None:
    assert _violations(path.read_text(encoding="utf-8"), is_rules=path == RULES) == []


@pytest.mark.parametrize(
    "source",
    [
        "from app.modules.task.output_types import OUTPUT_TYPE_CATALOG",
        "from app.modules.task.models import AnnotationRecord",
        "from app.modules.task.service import TaskSettingsReader",
        "from app.modules.dataset.service import version_item_ids",
        "import app.modules.task.answer_types",
        "from .output_settings import OUTPUT_SETTINGS_CATALOG",
        'if row.export_format == "json": pass',
        'if export_format in ("json",): pass',
        "match row.export_format:\n    case 'json': pass",
    ],
)
def test_what_does_not_belong_is_noticed(source: str) -> None:
    assert len(_violations(source)) == 1
