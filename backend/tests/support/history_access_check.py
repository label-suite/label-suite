"""Find code that goes around the entrances of the annotation history (annotation-history D3).

``history_violations`` reads one source file with ``ast`` and returns every place that breaks
one of four rules; what each of them stops is in ``Rule``. It cannot see a table name put
together from pieces or an attribute that is overwritten: that is for the review.
"""

import ast
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Literal

__all__ = ["Rule", "Violation", "history_violations"]

type Rule = Literal["table", "repository", "viewer", "standings"]
"""What was gone around.

- ``table``: the events are only named in the models and in ``repository/history.py``.
- ``repository``: only the three ``history_*`` services use ``repository/history.py``.
- ``viewer``: only ``HistoryReader`` makes a viewer, because it looks the membership up.
- ``standings``: nobody hands ``HistoryReader`` a review standing of his own.
"""

TASK = PurePosixPath("modules/task")
MODELS = TASK / "models"
MODEL = MODELS / "history_events.py"
REPOSITORY = TASK / "repository" / "history.py"
READER = TASK / "service" / "history_reader.py"
SERVICES = frozenset(
    TASK / "service" / name
    for name in ("history_writer.py", "history_reader.py", "history_session_references.py")
)

EVENT = "AnnotationHistoryEvent"
TABLE = "annotation_history_event"
VIEWER = "HistoryViewer"
READER_CLASS = "HistoryReader"
REPOSITORY_MODULE = "app.modules.task.repository.history"
REPOSITORY_NAMES = frozenset({"HistoryRepository", "referenced_sessions"})


@dataclass(frozen=True, order=True)
class Violation:
    """One line that breaks a rule."""

    path: str
    line: int
    rule: Rule


def history_violations(path: str, source: str) -> list[Violation]:
    """Return every violation in a file, by line.

    Args:
        path: The file, relative to ``app/`` and with ``/`` between its parts.
        source: Its text.

    Raises:
        SyntaxError: ``source`` is not Python.
    """
    where = PurePosixPath(path)
    tree = ast.parse(source)
    found: set[tuple[int, Rule]] = set()
    if MODELS not in where.parents and where != REPOSITORY:
        found |= {(line, "table") for line in _names(tree, frozenset({EVENT}))}
    if where != MODEL:
        found |= {(line, "table") for line in _strings(tree)}
    if where not in SERVICES and where != REPOSITORY:
        found |= {(line, "repository") for line in _uses_of_repository(tree, where)}
    if where != READER:
        found |= {(line, "viewer") for line in _made_viewers(tree)}
    found |= {(line, "standings") for line in _given_standings(tree)}
    return sorted(Violation(path, line, rule) for line, rule in found)


def _names(tree: ast.AST, names: frozenset[str]) -> set[int]:
    """Return the lines that import, use or reach for one of the names."""
    lines: set[int] = set()
    for node in ast.walk(tree):
        if (
            (isinstance(node, ast.Name) and node.id in names)
            or (isinstance(node, ast.Attribute) and node.attr in names)
            or (
                isinstance(node, ast.ImportFrom)
                and any(alias.name in names for alias in node.names)
            )
        ):
            lines.add(node.lineno)
    return lines


def _docstrings(tree: ast.AST) -> set[int]:
    """Return the ids of the constants that are docstrings, attribute ones included."""
    return {
        id(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
    }


def _strings(tree: ast.AST) -> set[int]:
    documentation = _docstrings(tree)
    return {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and TABLE in node.value
        and id(node) not in documentation
    }


def _module_of(node: ast.ImportFrom, where: PurePosixPath) -> str:
    """Return the absolute module an import names, a relative one resolved from ``where``."""
    module = node.module or ""
    if node.level == 0:
        return module
    package = ("app", *where.parts[: -node.level])
    return ".".join([*package, module] if module else package)


def _uses_of_repository(tree: ast.AST, where: PurePosixPath) -> set[int]:
    lines = _names(tree, REPOSITORY_NAMES)
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            module = _module_of(node, where)
            named = {module} | {f"{module}.{alias.name}" for alias in node.names}
        elif isinstance(node, ast.Import):
            named = {alias.name for alias in node.names}
        else:
            continue
        if REPOSITORY_MODULE in named:
            lines.add(node.lineno)
    return lines


def _aliases(tree: ast.AST, name: str) -> set[str]:
    """Return what the file calls ``name``: the name itself and every alias."""
    return {name} | {
        alias.asname
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
        if alias.name == name and alias.asname
    }


def _annotations(tree: ast.AST) -> list[ast.expr]:
    found: list[ast.expr] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.arg | ast.AnnAssign) and node.annotation is not None:
            found.append(node.annotation)
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and node.returns is not None:
            found.append(node.returns)
        elif isinstance(node, ast.Subscript):
            found.append(node.slice)
    return found


def _made_viewers(tree: ast.AST) -> set[int]:
    """Return the lines that use the viewer's type as a value or copy a viewer with changes."""
    names = _aliases(tree, VIEWER)
    typed = {id(inner) for each in _annotations(tree) for inner in ast.walk(each)}
    viewers = {
        node.arg
        for node in ast.walk(tree)
        if isinstance(node, ast.arg)
        and node.annotation is not None
        and any(isinstance(n, ast.Name) and n.id in names for n in ast.walk(node.annotation))
    }
    lines: set[int] = set()
    for node in ast.walk(tree):
        named = isinstance(node, ast.Name) and node.id in names
        reached = isinstance(node, ast.Attribute) and node.attr == VIEWER
        if (named or reached) and id(node) not in typed:
            lines.add(node.lineno)  # type: ignore[attr-defined]
        elif isinstance(node, ast.Call) and _called(node).endswith("replace") and node.args:
            copied = ast.unparse(node.args[0])
            if copied in viewers or "viewer" in copied.lower():
                lines.add(node.lineno)
    return lines


def _called(node: ast.Call) -> str:
    return ast.unparse(node.func)


def _given_standings(tree: ast.AST) -> set[int]:
    """Return the lines of calls that pass ``standings``, or ``**`` to the reader."""
    readers = _aliases(tree, READER_CLASS)
    return {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        for keyword in node.keywords
        if keyword.arg == "standings"
        or (keyword.arg is None and _called(node).rsplit(".", 1)[-1] in readers)
    }
