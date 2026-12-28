"""Find code that goes around the entrances of the annotation history (annotation-history D3).

``history_violations`` reads one source file with ``ast`` and returns every place that breaks
one of four rules; what each of them stops is in ``Rule``. It cannot see a table name put
together from pieces or an attribute that is overwritten: that is for the review.
"""

import ast
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Literal

__all__ = ["Rule", "Violation", "history_violations"]

type Rule = Literal["table", "repository", "viewer", "standings"]
"""What was gone around.

- ``table``: the events are only named in their model and in ``repository/history.py``.
- ``repository``: only the three ``history_*`` services use ``repository/history.py``, and each
  only the part of it in ``PARTS``: the reader cannot write and the writer cannot read back.
- ``viewer``: only ``HistoryReader`` makes a viewer, because it looks the membership up.
- ``standings``: nobody hands ``HistoryReader`` a review standing of his own.
"""

TASK = PurePosixPath("modules/task")
MODELS = TASK / "models"
MODEL = MODELS / "history_events.py"
REPOSITORY = TASK / "repository" / "history.py"
READER = TASK / "service" / "history_reader.py"
CLASS = "HistoryRepository"
PARTS: Mapping[PurePosixPath, tuple[frozenset[str], frozenset[str]]] = {
    TASK / "service" / "history_writer.py": (
        frozenset({CLASS}),
        frozenset({"add_events", "frozen_configs", "last_event_nos", "lock_units", "member_role"}),
    ),
    READER: (
        frozenset({CLASS, "UnitRow"}),
        frozenset({"contents", "headers", "units_of_items"}),
    ),
    TASK / "service" / "history_session_references.py": (
        frozenset({"referenced_sessions"}),
        frozenset(),
    ),
}
"""What each service may import from the repository's module and call on the repository."""

EVENT = "AnnotationHistoryEvent"
TABLE = "annotation_history_event"
VIEWER = "HistoryViewer"
READER_CLASS = "HistoryReader"
REPOSITORY_MODULE = "app.modules.task.repository.history"
REPOSITORY_NAMES = frozenset({CLASS, "referenced_sessions"})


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
    if where not in {MODEL, REPOSITORY}:
        exported = _exports(tree) if where == MODELS / "__init__.py" else set()
        found |= {(line, "table") for line in _names(tree, frozenset({EVENT})) - exported}
    if where != MODEL:
        found |= {(line, "table") for line in _strings(tree)}
    if where in PARTS:
        found |= {(line, "repository") for line in _beyond_its_part(tree, where)}
    elif where != REPOSITORY:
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


def _exports(tree: ast.AST) -> set[int]:
    """Return the lines on which a package takes the event over from its own module."""
    return {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        and node.module == "app.modules.task.models.history_events"
    }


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


def _beyond_its_part(tree: ast.AST, where: PurePosixPath) -> set[int]:
    """Return the lines on which a service uses more of the repository than its part.

    A repository is followed by the name it is given: one that is made, or handed in with its
    type, may only have the methods of the part called on it and may not be passed on.
    """
    imports, methods = PARTS[where]
    return _other_imports(tree, where, imports) | _other_calls(tree, methods)


def _other_imports(tree: ast.AST, where: PurePosixPath, imports: frozenset[str]) -> set[int]:
    lines: set[int] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.ImportFrom | ast.Import):
            continue
        if isinstance(node, ast.ImportFrom) and _module_of(node, where) == REPOSITORY_MODULE:
            if any(alias.name not in imports for alias in node.names):
                lines.add(node.lineno)
        elif node.lineno in _uses_of_repository(ast.Module([node], []), where):
            lines.add(node.lineno)
    return lines


def _other_calls(tree: ast.AST, methods: frozenset[str]) -> set[int]:
    lines: set[int] = set()
    classes = _aliases(tree, CLASS)
    typed = {id(inner) for each in _annotations(tree) for inner in ast.walk(each)}
    kept = _kept(tree, classes)
    allowed: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr in methods:
            allowed.add(id(node.value))
        elif isinstance(node, ast.Assign | ast.AnnAssign) and _makes(node.value, classes):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            allowed |= {id(node.value), *(id(target) for target in targets)}
        elif _makes(node, classes):
            allowed.add(id(node.func))  # type: ignore[attr-defined]
    for node in ast.walk(tree):
        used = isinstance(node, ast.Name | ast.Attribute) and ast.unparse(node) in kept | classes
        if (used or _makes(node, classes)) and id(node) not in allowed | typed:
            lines.add(node.lineno)  # type: ignore[attr-defined]
    return lines


def _makes(node: ast.AST | None, classes: set[str]) -> bool:
    return isinstance(node, ast.Call) and _called(node) in classes


def _kept(tree: ast.AST, classes: set[str]) -> set[str]:
    """Return what the file calls its repositories, such as ``self._events``."""
    kept: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and _makes(node.value, classes):
            kept |= {ast.unparse(target) for target in node.targets}
        elif isinstance(node, ast.AnnAssign) and _makes(node.value, classes):
            kept.add(ast.unparse(node.target))
        elif isinstance(node, ast.arg) and node.annotation is not None:
            named = {ast.unparse(inner) for inner in ast.walk(node.annotation)}
            if named & classes:
                kept.add(node.arg)
    return kept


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
