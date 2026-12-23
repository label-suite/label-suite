"""Every file that reads protected values, public values or answers is held to 90% coverage.

``critical-coverage.json`` lists the files of the item "answer-isolation" by hand, and a list by
hand is forgotten (spec ci-quality-gates "漏列讀內容的檔案時失敗", #1279). This check finds the
files in the program with ``ast``: those that name the model of the protected half, the
functions that read public values, or the column of the answers. A new one fails here until it is
listed, and the coverage job then measures it.
"""

import ast
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
APP = ROOT / "backend" / "app"
LIST = ROOT / "critical-coverage.json"

READS = frozenset(
    {
        "DatasetItemPrivate",
        "public_values",
        "iter_public_values",
        "is_public_in_every_record",
        "answer_payload",
    }
)
"""What a file has to name to read an item's content or an answer."""


def _said(node: ast.AST) -> set[str]:
    """Return the names a node imports, defines, uses or passes by keyword."""
    if isinstance(node, ast.Import | ast.ImportFrom):
        return {part for alias in node.names for part in alias.name.split(".")}
    if isinstance(node, ast.Attribute):
        return {node.attr}
    if isinstance(node, ast.Name):
        return {node.id}
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        return {node.name}
    if isinstance(node, ast.keyword):
        return {node.arg or ""}
    return set()


def reads(source: str) -> list[str]:
    """Return what the source names of ``READS``; a docstring does not count."""
    said = {name for node in ast.walk(ast.parse(source)) for name in _said(node)}
    return sorted(said & READS)


def missing(files: dict[str, str], listed: list[str]) -> list[str]:
    """Return a message for each file that reads content and is not listed.

    Args:
        files: The sources by path from the repository root.
        listed: The entries of the item; one that ends in ``/`` is a directory.
    """
    return [
        f"{path}: reads {', '.join(found)} but is not under answer-isolation in {LIST.name}"
        for path, source in sorted(files.items())
        if (found := reads(source))
        and not any(
            path == each or (each.endswith("/") and path.startswith(each)) for each in listed
        )
    ]


def _program() -> dict[str, str]:
    """Return every source; not the models, which declare the columns, nor the package files."""
    return {
        path.relative_to(ROOT).as_posix(): path.read_text()
        for path in APP.rglob("*.py")
        if path.name != "__init__.py" and path.parent.name != "models"
    }


def _listed() -> list[str]:
    [item] = [
        each for each in json.loads(LIST.read_text())["items"] if each["id"] == "answer-isolation"
    ]
    listed: list[str] = item["backend"]
    return listed


def test_every_file_that_reads_content_is_listed() -> None:
    files = _program()

    assert missing(files, _listed()) == []
    assert "backend/app/modules/task/service/item_texts.py" in files


@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.dataset.models.private_items import DatasetItemPrivate",
        "values = await dataset_service.public_values(db, items, columns)",
        "from app.modules.dataset.service import public_values as read",
        "named = await is_public_in_every_record(db, version_id, column)",
        "query = select(AnnotationRecord.answer_payload)",
        "row = Row(answer_payload=answer)",
    ],
)
def test_a_file_that_is_not_listed_is_named(line: str) -> None:
    """Scenario: 漏列讀內容的檔案時失敗, with a file that does not exist."""
    path = "backend/app/modules/task/service/new_reader.py"

    [told] = missing({path: f"{line}\n"}, _listed())

    assert told.startswith(f"{path}: reads ")


def test_a_listed_file_a_listed_directory_and_a_docstring_pass() -> None:
    source = "from app.modules.dataset.service import public_values\n"

    assert missing({"backend/app/a.py": source}, ["backend/app/a.py"]) == []
    assert missing({"backend/app/x/a.py": source}, ["backend/app/x/"]) == []
    assert missing({"backend/app/b.py": '"""Uses ``public_values``."""\n'}, []) == []
