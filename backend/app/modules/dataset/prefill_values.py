"""One value of a dataset in the shape to prefill an answer with (spec 04-02 §預填).

What shape a value has is judged by ``column_facts``, the same way as when its file was counted.
Pure functions. The result holds what the shape has and nothing else that stood beside it, and
nothing is worked out from a text (Hard Rule 6).
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, TypedDict

from app.modules.dataset.column_facts import ColumnShape, ends, is_position, judge
from app.modules.dataset.reading_rules import is_answer

__all__ = [
    "ClassifiedValue",
    "PrefillPart",
    "PrefillPosition",
    "PrefillScore",
    "PrefillSpan",
    "PrefillTriple",
    "classify_value",
]

UNKNOWN_SEGMENT = -1
"""The segment of a position that names one which cannot exist."""
_MAX_SEGMENT = 2**31 - 1


class PrefillPosition(TypedDict):
    """Where a piece of text is, in characters; as written, so it may be anywhere."""

    segment: int | None
    start: float
    end: float


class PrefillSpan(TypedDict):
    """A marked piece of text.

    Without a place ``start`` and ``end`` are ``None`` and ``text`` is what the dataset gives
    instead; ``utterance`` is what it wrote for the turn, in its spelling.
    """

    label: str
    text: str | None
    segment: int | None
    utterance: str | None
    start: float | None
    end: float | None


class PrefillPart(TypedDict):
    """One part of a triple; without a position when the dataset gives none."""

    text: str
    position: PrefillPosition | None
    utterance: str | None


class PrefillTriple(TypedDict):
    """Two pieces of text and what relates them."""

    first: PrefillPart
    relation: PrefillPart
    second: PrefillPart
    relation_type: str | None


class PrefillScore(TypedDict):
    """One dimension and its number."""

    name: str
    value: float


@dataclass(frozen=True, slots=True)
class ClassifiedValue:
    """One value of a known shape with nothing in it but what the shape has.

    Attributes:
        shape: Its shape; never ``mixed_lists`` or ``other``.
        value: A text, a number, or a list of texts, paths or the dictionaries above.
    """

    shape: ColumnShape
    value: Any = field(repr=False)


def _segment(item: Mapping[str, Any]) -> int | None:
    segment = item.get("segment")
    if segment is None:
        return None
    is_whole = type(segment) is int or (type(segment) is float and segment.is_integer())
    return int(segment) if is_whole and 0 <= segment <= _MAX_SEGMENT else UNKNOWN_SEGMENT


def _position(item: Mapping[str, Any]) -> PrefillPosition:
    return {"segment": _segment(item), "start": item["start"], "end": item["end"]}


def _utterance(item: Mapping[str, Any], text: Callable[[str], str]) -> str | None:
    """Return the number of a turn as written; what is no text, number or boolean is none."""
    written = item.get("utterance")
    if isinstance(written, bool):
        return "true" if written else "false"
    return text(str(written)) if isinstance(written, str) else None


def _part(item: Any, text: Callable[[str], str]) -> PrefillPart:
    if isinstance(item, str):
        return {"text": text(item), "position": None, "utterance": None}
    return {
        "text": text(item["text"]),
        "position": _position(item) if is_position(item) else None,
        "utterance": _utterance(item, text),
    }


def _triple(item: Mapping[str, Any], text: Callable[[str], str]) -> PrefillTriple:
    first, second = ends(item)
    kind = item.get("relation_type")
    return {
        "first": _part(first, text),
        "relation": _part(item["rel"], text),
        "second": _part(second, text),
        "relation_type": text(kind) if isinstance(kind, str) and is_answer(kind) else None,
    }


def _span(item: Mapping[str, Any], text: Callable[[str], str]) -> PrefillSpan:
    is_placed = is_position(item)
    segment = _segment(item)
    return {
        "label": text(item["label"]),
        "text": None if is_placed else text(item["text"]),
        "segment": segment,
        "utterance": _utterance(item, text),
        "start": item["start"] if is_placed else None,
        "end": item["end"] if is_placed else None,
    }


def _tidy(shape: ColumnShape, value: Any, text: Callable[[str], str]) -> Any:
    match shape:
        case "label":
            return text(value)
        case "label_list":
            return [text(label) for label in value]
        case "label_paths":
            return [[text(step) for step in path] for path in value]
        case "number_map":
            return [PrefillScore(name=text(name), value=each) for name, each in value.items()]
        case "spans":
            return [_span(item, text) for item in value]
        case "triples":
            return [_triple(item, text) for item in value]
        case _:
            return value


def classify_value(
    value: object, text: Callable[[str], str] = str, *, unplaced: bool = False
) -> ClassifiedValue | None:
    """Return a value in its shape, without anything the shape does not have.

    Positions, labels and numbers stay as written, whether they make sense or not; a segment
    that is no index becomes ``UNKNOWN_SEGMENT``. Positions are never worked out from a text.

    Args:
        value: The decoded JSON value; numbers are ``int`` or ``float``. The ``utterance`` of a
            piece of text is only taken as a text or a boolean.
        text: What makes a text fit for a response.
        unplaced: Whether its column has entities without a place, which are ``spans`` then.

    Returns:
        ``None`` when there is no value or no output type could take it.
    """
    judged = judge(value)
    if judged is None:
        return None
    shape, is_sound, is_unplaced = judged
    if unplaced and is_unplaced:
        shape = "spans"
    if not is_sound or shape in ("mixed_lists", "other"):
        return None
    return ClassifiedValue(shape, _tidy(shape, value, text))
