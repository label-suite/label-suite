"""Every file that reads protected values, public values or answers is held to 90% coverage.

``critical-coverage.json`` lists the files of the item "answer-isolation" by hand, and a list by
hand is forgotten (spec ci-quality-gates "漏列讀內容的檔案時失敗", #1279). This check finds the
files in the program with ``ast``: those that name a column that holds content, a repository or a
function that returns it, or that take a whole row of a model with such a column. A new one fails
here until it is listed, and the coverage job then measures it.
"""

import ast
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
APP = ROOT / "backend" / "app"
LIST = ROOT / "critical-coverage.json"

COLUMNS = frozenset({"public_payload", "hidden_answer", "protected_payload", "answer_payload"})
"""The columns that hold an item's content or an answer; their names count as strings too."""

READS = COLUMNS | {
    "DatasetItemPrivate",
    "ProtectedItemReader",
    "PublicItemRepository",
    "current_record",
    "is_public_in_every_record",
    "iter_public_values",
    "public_values",
}
"""What a file has to name to read an item's content or an answer."""

ROWS = frozenset({"DatasetItem", "AnnotationRecord"})
"""The models whose whole row brings content along."""


def _said(node: ast.AST) -> set[str]:
    """Return the names a node imports, defines, uses, passes by keyword or spells out."""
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
    if isinstance(node, ast.Constant) and node.value in COLUMNS:
        return {str(node.value)}
    return set()


def _written(tree: ast.Module) -> set[int]:
    """Return the keywords of ``.values(column=...)``, which write a column and read none."""
    return {
        id(keyword)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "values"
        for keyword in node.keywords
    }


def _whole_rows(tree: ast.Module) -> set[str]:
    """Return the models of ``ROWS`` that are selected or loaded whole."""
    taken = {
        argument.id
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and (node.func.id if isinstance(node.func, ast.Name) else getattr(node.func, "attr", ""))
        in ("select", "get", "get_one", "scalars", "aliased")
        for argument in node.args
        if isinstance(argument, ast.Name)
    }
    return taken & ROWS


def _is_only_exports(tree: ast.Module) -> bool:
    """Whether a package file does nothing but import names and list them."""
    return all(
        isinstance(node, ast.Import | ast.ImportFrom)
        or (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant))
        or (
            isinstance(node, ast.Assign)
            and [ast.unparse(target) for target in node.targets] == ["__all__"]
        )
        for node in tree.body
    )


def reads(source: str, *, package: bool = False) -> list[str]:
    """Return what the source reads content by; a docstring does not count.

    Args:
        source: The source.
        package: Whether it is an ``__init__.py``; one that only passes names on reads nothing.
    """
    tree = ast.parse(source)
    if package and _is_only_exports(tree):
        return []
    written = _written(tree)
    said = {name for node in ast.walk(tree) if id(node) not in written for name in _said(node)}
    return sorted((said & READS) | {f"a whole {name}" for name in _whole_rows(tree)})


def missing(files: dict[str, str], listed: list[str]) -> list[str]:
    """Return a message for each file that reads content and is not listed.

    Args:
        files: The sources by path from the repository root.
        listed: The entries of the item; one that ends in ``/`` is a directory.
    """
    return [
        f"{path}: reads {', '.join(found)} but is not under answer-isolation in {LIST.name}"
        for path, source in sorted(files.items())
        if (found := reads(source, package=path.endswith("/__init__.py")))
        and not any(
            path == each or (each.endswith("/") and path.startswith(each)) for each in listed
        )
    ]


def _program() -> dict[str, str]:
    """Return every source but the models, which declare the columns."""
    return {
        path.relative_to(ROOT).as_posix(): path.read_text()
        for path in APP.rglob("*.py")
        if path.parent.name != "models"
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
        "query = select(DatasetItem.public_payload)",
        "async for item_id, payload in PublicItemRepository(db).payloads(ids): pass",
        "query = select(items.c.public_payload)",
        'answer = row["answer_payload"]',
        "query = select(DatasetItem)",
        "row = await db.get(AnnotationRecord, record_id)",
        "row = await AnnotationWorkRepository(db).current_record(task, run, slot, member)",
    ],
)
@pytest.mark.parametrize("name", ["new_reader.py", "new_package/__init__.py"])
def test_a_file_that_is_not_listed_is_named(line: str, name: str) -> None:
    """Scenario: 漏列讀內容的檔案時失敗, with a file that does not exist."""
    path = f"backend/app/modules/task/service/{name}"
    line = f"async def read(db):\n    {line}"

    [told] = missing({path: f"{line}\n"}, _listed())

    assert told.startswith(f"{path}: reads ")


def test_a_listed_file_a_listed_directory_and_a_docstring_pass() -> None:
    source = "from app.modules.dataset.service import public_values\n"

    assert missing({"backend/app/a.py": source}, ["backend/app/a.py"]) == []
    assert missing({"backend/app/x/a.py": source}, ["backend/app/x/"]) == []
    assert missing({"backend/app/b.py": '"""Uses ``public_values``."""\n'}, []) == []


def test_passing_a_name_on_and_writing_a_column_read_nothing() -> None:
    exports = """\
from app.modules.dataset.service.public_values import public_values

__all__ = ["public_values"]
"""

    assert reads(exports, package=True) == []
    assert reads(exports) == ["public_values"]
    assert reads("insert(DatasetItem).values(public_payload=bindparam('payload'))") == []
