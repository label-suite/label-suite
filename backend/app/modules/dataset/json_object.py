"""Decoding one JSON object while keeping the exact text of each of its members.

``json`` alone gives values, and writing them out again would change ``1.10``, ``1E5`` or an
escape. ``read_object`` walks the first level itself and lets the standard library's compiled
scanner decode each name and value, so the text between them can be cut out as it is.
"""

import json
import re
from collections.abc import Callable
from math import inf, isfinite
from typing import Literal, cast

from app.modules.dataset.json_window import match_end

__all__ = [
    "ObjectMembers",
    "RefusedObjectError",
    "RefusedObjectCode",
    "nesting",
    "read_flat_object",
    "read_object",
    "read_string",
]

type RefusedObjectCode = Literal["duplicate_field", "unsupported_number"]
type ObjectMembers = tuple[list[str], list[object], list[str]]
"""The names, the decoded values and the file's own text of each member, ``"id": 1``."""

_SPACE = " \t\n\r"
_SPACES = re.compile(r"[ \t\n\r]*+")
_BRACKETS = re.compile(r'"(?:[^"\\]|\\.)*+"|[\[\]{}]')
_STRING = r'"[^"\\]*+(?:\\.[^"\\]*+)*+"'
_FLAT_MEMBER = re.compile(rf"{_STRING}[ \t\n\r]*+:[ \t\n\r]*+(?:{_STRING}|[-+.0-9A-Za-z]++)")
"""One member of a valid object whose value is neither an array nor an object."""


class RefusedObjectError(Exception):
    """The object is JSON the platform cannot keep; carries only the reason.

    Attributes:
        code: Why.
    """

    def __init__(self, code: RefusedObjectCode) -> None:
        super().__init__(code)
        self.code = code


def _constant(_text: str) -> object:
    raise RefusedObjectError("unsupported_number")


def _number(text: str) -> float:
    value = float(text)
    if not isfinite(value):
        raise RefusedObjectError("unsupported_number")
    return value


def _unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise RefusedObjectError("duplicate_field")
    return fields


# Both come from the standard library but are missing from its type stubs; ``raw_decode``, the
# typed way in, costs a third more on a file with many columns. No rule asks whether a number
# was written as an integer, only whether a double can hold it.
_scan_name = cast(Callable[[str, int, bool], tuple[str, int]], vars(json.decoder)["scanstring"])
_scan_value = cast(
    Callable[[str, int], tuple[object, int]],
    vars(
        json.JSONDecoder(
            object_pairs_hook=_unique,
            parse_float=_number,
            parse_int=_number,
            parse_constant=_constant,
        )
    )["scan_once"],
)
# Without a Python call for every number: a flat object shows an infinite one at a glance.
_scan_flat = cast(
    Callable[[str, int], tuple[object, int]],
    vars(
        json.JSONDecoder(
            object_pairs_hook=_unique, parse_float=float, parse_int=float, parse_constant=_constant
        )
    )["scan_once"],
)


def _find(text: str, pos: int, wanted: str) -> int:
    """Return where ``wanted`` is after white space only.

    Raises:
        IndexError: Something else, or nothing, is there.
    """
    pos = match_end(_SPACES, text, pos)
    if text[pos] != wanted:
        raise IndexError
    return pos


def read_object(text: str, pos: int) -> tuple[ObjectMembers, int]:
    """Read the object whose ``{`` is at ``pos``.

    Args:
        text: JSON text; it may be cut off after the object, or inside it.
        pos: Where the object starts.

    Returns:
        The members in file order, a repeated first-level name included, and the position
        after the object.

    Raises:
        IndexError, StopIteration, ValueError: The object is cut off or is not JSON. A
            ``ValueError`` may be the ``json`` module's, which holds ``text``: never let it out.
        RefusedObjectError: A nested object repeats a name, or a number does not fit a double.
        RecursionError: It nests too deep to be decoded.
    """
    names: list[str] = []
    values: list[object] = []
    members: list[str] = []
    pos = match_end(_SPACES, text, pos + 1)
    if text[pos] == "}":
        return (names, values, members), pos + 1
    while True:
        start = pos if text[pos] == '"' else _find(text, pos, '"')
        name, pos = _scan_name(text, start + 1, True)
        if text[pos] != ":":
            pos = _find(text, pos, ":")
        pos += 1
        if text[pos] in _SPACE:
            pos = match_end(_SPACES, text, pos)
        value, pos = _scan_value(text, pos)
        names.append(name)
        values.append(value)
        members.append(text[start:pos])
        if text[pos] in _SPACE:
            pos = match_end(_SPACES, text, pos)
        if text[pos] == "}":
            return (names, values, members), pos + 1
        if text[pos] != ",":
            raise IndexError
        pos += 1


def read_flat_object(text: str, pos: int) -> tuple[ObjectMembers, int] | None:
    """Do what ``read_object`` does in half the time, when no value is an array or object.

    The compiled scanner checks and decodes the whole object at once; one pattern then cuts
    the members out, which only works without nesting.

    Args:
        text: As for ``read_object``.
        pos: Where the object starts.

    Returns:
        What ``read_object`` returns, or ``None`` when it has to do it.

    Raises:
        StopIteration, ValueError, RefusedObjectError, RecursionError: As ``read_object``; a
            repeated first-level name is refused here already.
    """
    fields, end = _scan_flat(text, pos)
    if text.count("{", pos, end) + text.count("[", pos, end) > 1 or not isinstance(fields, dict):
        return None
    values = list(fields.values())
    if inf in values or -inf in values:
        raise RefusedObjectError("unsupported_number")
    members = _FLAT_MEMBER.findall(text, pos + 1, end)
    if len(members) != len(values):
        return None
    return (list(fields), values, members), end


def read_string(text: str, pos: int) -> str | None:
    """Return the string whose opening quote is at ``pos``; ``None`` when it is not whole."""
    try:
        return _scan_name(text, pos + 1, True)[0]
    except ValueError:
        return None


def nesting(text: str) -> int:
    """Return how deep a valid JSON text nests, its outermost container being 1."""
    depth = deepest = 0
    for match in _BRACKETS.finditer(text):
        if match.group() in ("[", "{"):
            depth += 1
            deepest = max(deepest, depth)
        elif match.group() in ("]", "}"):
            depth -= 1
    return deepest
