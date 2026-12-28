"""Nobody can choose who reviews what (spec review-assignment "沒有任何角色能指定或改派審核單位").

The exported contract is read, so an endpoint that is added later is looked at as well.
"""

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

DOCUMENT: dict[str, Any] = json.loads(
    (Path(__file__).parents[3] / "openapi.json").read_text(encoding="utf-8")
)
PERSON = re.compile(r"\w*reviewers?(?:membership|user|account)?(?:ids?)?", re.IGNORECASE)
"""A field that names a reviewer, unlike one with a text or a file for them."""

ROSTER = {"updateTaskReviewRoster"}
"""Says who reviews in the task at all, and never what."""


def _names(node: Any, seen: frozenset[str] = frozenset()) -> Iterator[str]:
    """Yield the name of every property and parameter below a node, references followed."""
    if isinstance(node, list):
        for each in node:
            yield from _names(each, seen)
    if not isinstance(node, dict):
        return
    reference = node.get("$ref")
    if isinstance(reference, str) and reference not in seen:
        found: Any = DOCUMENT
        for part in reference.removeprefix("#/").split("/"):
            found = found[part]
        yield from _names(found, seen | {reference})
    if "in" in node and isinstance(node.get("name"), str):
        yield node["name"]
    properties = node.get("properties")
    if isinstance(properties, dict):
        yield from properties
    for each in node.values():
        yield from _names(each, seen)


def test_no_request_can_name_the_reviewer_of_a_unit() -> None:
    """Scenario: 沒有指定審核員的入口."""
    asked = {
        operation["operationId"]: set(
            _names([operation.get("requestBody", {}), operation.get("parameters", [])])
        )
        for methods in DOCUMENT["paths"].values()
        for method, operation in methods.items()
        if method in {"post", "put", "patch", "delete"}
    }
    naming = {
        name for name, fields in asked.items() if any(PERSON.fullmatch(each) for each in fields)
    }

    assert len(asked) > 20
    assert "revision" in asked["updateTaskReviewRoster"]
    assert naming == ROSTER
