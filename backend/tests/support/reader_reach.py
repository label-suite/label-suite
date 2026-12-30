"""Which files of the task module a page can reach, and what a file takes (#1317, #1228).

The checks of the annotators' pages and of the reviewers' start from the routes and services of
their side and follow every import inside the task module, so a new helper is checked however it is
called. They follow import statements and do not see an import made at run time or an object handed
in; that no answer gets out is proved by the isolation tests, with real answers.
"""

import ast
from collections.abc import Collection, Mapping
from functools import cache
from pathlib import Path

__all__ = [
    "DECIDED",
    "MODULE",
    "RECORD",
    "imports_dataset",
    "parsed",
    "program",
    "reachable",
    "names_in",
    "takes_a_whole_record",
]

MODULE = Path(__file__).resolve().parents[2] / "app" / "modules" / "task"
TASK = "app.modules.task"
RECORD = "AnnotationRecord"
DECIDED = frozenset(
    {
        "AnnotationArbitrationVote",
        "AnnotationExceptionResolution",
        "AnnotationFinalAnswer",
        "AnnotationReviewRevision",
    }
)
"""What holds a decision of the review; no page of an annotator may name one (Hard Rule 6)."""


@cache
def parsed(source: str) -> ast.Module:
    """Return the tree of a source; each test looks at the whole module."""
    return ast.parse(source)


def names_in(node: ast.AST) -> set[str]:
    """Return the names a node imports or uses; a module by each of its parts."""
    if isinstance(node, ast.ImportFrom):
        named = {part for alias in node.names for part in alias.name.split(".")}
        return named | set((node.module or "").split("."))
    if isinstance(node, ast.Import):
        return {part for alias in node.names for part in alias.name.split(".")}
    if isinstance(node, ast.Attribute):
        return {node.attr}
    if isinstance(node, ast.Name):
        return {node.id}
    return set()


def imports_dataset(node: ast.AST) -> bool:
    if isinstance(node, ast.ImportFrom):
        module = node.module or ""
        whole = {f"{module}.{alias.name}" for alias in node.names} | {module}
    elif isinstance(node, ast.Import):
        whole = {alias.name for alias in node.names}
    else:
        return False
    return any(name.startswith("app.modules.dataset") for name in whole)


def takes_a_whole_record(tree: ast.Module) -> bool:
    """Whether the record's model is used otherwise than for one of its columns."""
    columns = {id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Attribute)}
    joined = {
        id(argument)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in ("join", "outerjoin")
        for argument in node.args
    }
    return any(
        isinstance(node, ast.Name) and node.id == RECORD and id(node) not in columns | joined
        for node in ast.walk(tree)
    )


def program() -> dict[str, str]:
    """Return every source of the task module by its path in it."""
    return {path.relative_to(MODULE).as_posix(): path.read_text() for path in MODULE.rglob("*.py")}


def _file_of(module: str, files: Mapping[str, str]) -> str | None:
    """Return the file of a module of the task module, or ``None`` when it is not one."""
    if module != TASK and not module.startswith(f"{TASK}."):
        return None
    path = module.removeprefix(TASK).removeprefix(".").replace(".", "/")
    found = (f"{path}.py", f"{path}/__init__.py" if path else "__init__.py")
    return next((each for each in found if each in files), None)


def _source_of(node: ast.ImportFrom, path: str) -> str:
    """Return the module an import names, a relative one seen from the file ``path``."""
    if node.level == 0:
        return node.module or ""
    package = [*TASK.split("."), *path.split("/")[:-1]]
    parents = package[: len(package) - (node.level - 1)]
    return ".".join([*parents, *([node.module] if node.module else [])])


def _imported(path: str, files: Mapping[str, str], names: Collection[str] | None) -> set[str]:
    """Return the files ``path`` imports; of a package file only those that give ``names``.

    A package passes on names of all its files, and importing one of them reaches one of those.
    """
    reached: set[str] = set()
    passed_on: set[str] = set()
    for node in ast.walk(parsed(files[path])):
        if isinstance(node, ast.Import):
            reached |= {found for each in node.names if (found := _file_of(each.name, files))}
        if not isinstance(node, ast.ImportFrom):
            continue
        module = _source_of(node, path)
        source = _file_of(module, files)
        taken = [
            each
            for each in node.names
            if names is None or each.name == "*" or (each.asname or each.name) in names
        ]
        if source is None or not taken:
            continue
        passed_on |= {each.asname or each.name for each in taken}
        modules = {each.name for each in taken if _file_of(f"{module}.{each.name}", files)}
        reached |= {str(_file_of(f"{module}.{name}", files)) for name in modules}
        asked = {each.name for each in taken} - modules
        if not asked:
            continue
        if source.endswith("__init__.py"):
            reached |= _imported(source, files, None if "*" in asked else asked)
            if "*" in asked:
                reached.add(source)
        else:
            reached.add(source)
    # A name the package does not pass on is made in the package file itself.
    if names is not None and "*" not in passed_on and set(names) - passed_on:
        reached.add(path)
    return reached


def reachable(
    files: Mapping[str, str], entries: Collection[str], doors: Mapping[str, frozenset[str]]
) -> set[str]:
    """Return the entries and every file they import, directly or through others.

    Args:
        files: Every source by its path in the task module.
        entries: Where to start.
        doors: For a file that may read what others may not, the files it reads it through. They
            count as reached only by another way.
    """
    found, waiting = set(entries), list(entries)
    while waiting:
        path = waiting.pop()
        fresh = _imported(path, files, None) - found
        fresh -= doors.get(path, frozenset())
        found |= fresh
        waiting += fresh
    return found
