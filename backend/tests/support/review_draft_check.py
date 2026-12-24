"""Find code that reads a reviewer's unsent decisions on its own (annotation-review-assignment D8).

``draft_violations`` reads one source file with ``ast`` and returns every place that breaks one of
two rules; what each stops is in ``Rule``. It cannot see a table name put together from pieces:
that is for the review.
"""

import ast
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Literal

__all__ = ["REPOSITORY", "Rule", "Violation", "draft_violations"]

type Rule = Literal["model", "reviewer"]
"""What was gone around.

- ``model``: the drafts are only named in their model and in ``repository/review_drafts.py``.
- ``reviewer``: every public method of that repository asks for the reviewer's membership.
"""

REPOSITORY = PurePosixPath("modules/task/repository/review_drafts.py")
MODEL = PurePosixPath("modules/task/models/review_drafts.py")
CLASS = "AnnotationReviewDraft"
TABLE = "annotation_review_draft"
MODULE = "review_drafts"
REVIEWER = "reviewer_membership_id"


@dataclass(frozen=True, order=True)
class Violation:
    """One line that breaks a rule."""

    path: str
    line: int
    rule: Rule


def draft_violations(path: str, source: str) -> list[Violation]:
    """Return every violation in a file, by line.

    Args:
        path: The file, relative to ``app/`` and with ``/`` between its parts.
        source: Its text.

    Raises:
        SyntaxError: ``source`` is not Python.
    """
    where, tree = PurePosixPath(path), ast.parse(source)
    if where == MODEL:
        return []
    if where == REPOSITORY:
        return [Violation(path, line, "reviewer") for line in sorted(_open_methods(tree))]
    named = {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.expr | ast.stmt) and _names_a_draft(node)
    }
    return [Violation(path, line, "model") for line in sorted(named | _strings(tree))]


def _names_a_draft(node: ast.AST) -> bool:
    """Whether a node imports, uses or reaches for the model or its module."""
    if isinstance(node, ast.ImportFrom):
        module = (node.module or "").split(".")
        names = {alias.name for alias in node.names}
        from_model = module[-2:] == ["models", MODULE]
        return from_model or CLASS in names or (module[-1] == "models" and MODULE in names)
    if isinstance(node, ast.Import):
        return any(alias.name.endswith(f"models.{MODULE}") for alias in node.names)
    return (isinstance(node, ast.Name) and node.id == CLASS) or (
        isinstance(node, ast.Attribute) and node.attr == CLASS
    )


def _strings(tree: ast.AST) -> set[int]:
    """Return the lines of the strings that name the table, docstrings left out."""
    documentation = {
        id(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
    }
    return {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and TABLE in node.value
        and id(node) not in documentation
    }


def _open_methods(tree: ast.AST) -> set[int]:
    """Return the public functions that can be called without saying whose draft it is."""
    return {
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        and not node.name.startswith("_")
        and REVIEWER not in _required(node.args)
    }


def _required(arguments: ast.arguments) -> set[str]:
    """Return the names of the parameters without a default."""
    positional = [*arguments.posonlyargs, *arguments.args]
    without = positional[: len(positional) - len(arguments.defaults)]
    keyword = [
        each
        for each, default in zip(arguments.kwonlyargs, arguments.kw_defaults, strict=True)
        if default is None
    ]
    return {each.arg for each in (*without, *keyword)}
