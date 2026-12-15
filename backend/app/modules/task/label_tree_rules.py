"""The settings checks of a ``label_tree`` field (task-new-preview-advanced design D5).

``validate_label_tree`` walks the tree with a loop, never recursion, and stops counting at
``maxNodes + 1``, so a huge or deeply nested value costs at most that many visits. It
checks the value as it is, without normalising it first: a coloured branch is
``branch_color`` and ``children`` that are not a list are ``wrong_type``; neither is fixed
silently. The limits are the field's ``max_depth``, ``max_nodes`` and ``max_text_length``;
a limit that is ``None`` is not checked. The frontend checker implements the same rules,
held to the same answers by ``tests/unit/task/output_settings_cases.json``.
"""

import math
import re
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.modules.task.output_settings_rules import FieldEntry, ProblemCode

__all__ = ["COLOR", "validate_label_tree"]

COLOR = re.compile(r"#[0-9A-Fa-f]{6}")
"""A label colour: ``#RRGGBB`` in either case."""

_Path = tuple[str | int, ...]
_Found = list[tuple[_Path, "ProblemCode"]]


def _text(path: _Path, value: object, limit: float) -> _Found:
    if not isinstance(value, str):
        return [(path, "wrong_type")]
    if not value.strip():
        return [(path, "blank_item")]
    return [(path, "too_long")] if len(value) > limit else []


def _color(path: _Path, node: Mapping[str, Any]) -> _Found:
    color = node.get("color")
    children = node.get("children")
    if isinstance(children, list) and children and color is not None:
        return [((*path, "color"), "branch_color")]
    if color is None:
        return []
    if not isinstance(color, str):
        return [((*path, "color"), "wrong_type")]
    return [] if COLOR.fullmatch(color) else [((*path, "color"), "invalid_color")]


def _node(path: _Path, node: Mapping[str, Any], seen: set[str], limit: float) -> _Found:
    found = _text((*path, "name"), node.get("name"), limit)
    found.extend(_color(path, node))
    node_id = node.get("id")
    id_problems = _text((*path, "id"), node_id, limit)
    if isinstance(node_id, str) and node_id.strip():
        if node_id in seen:
            id_problems.append(((*path, "id"), "duplicate_id"))
        seen.add(node_id)
    found.extend(id_problems)
    if not isinstance(node.get("children"), list):
        found.append(((*path, "children"), "wrong_type"))
    return found


def validate_label_tree(field: "FieldEntry", path: _Path, value: object) -> _Found:
    """Return the problems of one ``label_tree`` value, in walk order.

    A pure function: it does not change ``value`` and raises nothing. The caller sorts the
    problems of one field by ``ProblemCode`` order and turns an empty required tree into
    ``required``.

    Args:
        field: The declared field and its three limits.
        path: The field's path in the fragment, e.g. ``("label_options",)``.
        value: The tree, normally a list of nodes; not ``None``.

    Returns:
        ``(path, code)`` pairs in depth-first order. A node on level ``maxDepth + 1`` is
        ``too_deep`` and its subtree is not walked, so a branch reports only its shallowest
        such node; the node after ``maxNodes`` adds one ``too_many_nodes`` at ``path`` and
        ends the walk. An id or name is ``blank_item`` when blank and ``too_long`` over
        ``maxTextLength`` code points; a later repeated id is ``duplicate_id``; a branch
        with a colour is ``branch_color``.
    """
    if not isinstance(value, list):
        return [(path, "wrong_type")]
    max_depth = field.max_depth if field.max_depth is not None else math.inf
    max_nodes = field.max_nodes if field.max_nodes is not None else math.inf
    limit = field.max_text_length if field.max_text_length is not None else math.inf
    found: _Found = []
    seen: set[str] = set()
    visited = 0
    stack: list[tuple[_Path, object, int]] = [
        ((*path, index), node, 1) for index, node in enumerate(value)
    ][::-1]
    while stack:
        node_path, node, depth = stack.pop()
        visited += 1
        if visited > max_nodes:
            found.append((path, "too_many_nodes"))
            break
        if depth > max_depth:
            found.append((node_path, "too_deep"))
            continue
        if not isinstance(node, Mapping):
            found.append((node_path, "wrong_type"))
            continue
        found.extend(_node(node_path, node, seen, limit))
        children = node.get("children")
        if isinstance(children, list):
            stack.extend(
                [((*node_path, "children", i), c, depth + 1) for i, c in enumerate(children)][::-1]
            )
    return found
