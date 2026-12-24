"""Every public function that reads a dataset version says how it copes with one that goes (#1295).

A version nobody used loses its content when its task gets other files. A function another module
calls either reads inside ``whole_version`` or is listed, with the reason, as one that only reads
versions which never go. Whoever adds one has to choose.
"""

import ast
import inspect
import textwrap
from collections.abc import Callable
from typing import Any

import app.modules.dataset.service as dataset_service
from app.modules.dataset.service.whole_version import READS_FROZEN_VERSIONS

READERS = {
    "version_preview",
    "first_public_record",
    "kept_files",
    "check_kept",
    "check_version",
    "usable_columns",
    "version_lineage",
    "version_item_count",
    "version_item_ids",
    "version_answer_gaps",
}
"""The functions that may read the version a draft is bound to."""


def _public_functions(module: Any) -> dict[str, Callable[..., Any]]:
    """Return the exported functions that are given a session, a worker's as well."""
    exported = {name: getattr(module, name) for name in module.__all__}
    return {
        name: each
        for name, each in exported.items()
        if inspect.isfunction(each)
        and name != "whole_version"
        and "db" in inspect.signature(each).parameters
    }


def _looks_again(function: Callable[..., Any]) -> bool:
    """Whether the function itself reads inside ``async with whole_version(...)``."""
    tree = ast.parse(textwrap.dedent(inspect.getsource(function)))
    return any(
        isinstance(item.context_expr, ast.Call)
        and isinstance(item.context_expr.func, ast.Name)
        and item.context_expr.func.id == "whole_version"
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncWith)
        for item in node.items
    )


def undecided(functions: dict[str, Callable[..., Any]]) -> list[str]:
    """Return the functions that do neither, or both."""
    return sorted(
        name
        for name, each in functions.items()
        if _looks_again(each) == (name in READS_FROZEN_VERSIONS)
    )


def test_every_reader_has_chosen_one_side() -> None:
    functions = _public_functions(dataset_service)

    assert undecided(functions) == []
    assert functions.keys() - READS_FROZEN_VERSIONS.keys() == READERS
    assert READS_FROZEN_VERSIONS.keys() <= functions.keys()
    assert all(READS_FROZEN_VERSIONS.values())


def test_a_new_reader_that_has_not_chosen_is_named() -> None:
    async def version_words(db: object, version_id: object) -> None:
        """Read something of a version and say nothing about it."""

    functions = _public_functions(dataset_service)

    assert undecided({**functions, "version_words": version_words}) == ["version_words"]
    assert undecided({"public_values": dataset_service.kept_files}) == ["public_values"]
