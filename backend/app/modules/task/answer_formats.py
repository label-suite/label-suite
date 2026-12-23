"""How the answer of each output type is shaped (annotation-history D7).

``output_types.json`` registers for every output type one ``presentation``, which is one of
the five shapes of the data table dictionary (§``annotation_record``), and the
``answer_rules`` of that shape. ``_RULES`` says which rules a shape takes: a new rule is a new
line there, and nothing branches on an output type (Hard Rule 5). The functions only collect
problems as text; ``output_types`` raises them together, so the service does not start.
"""

import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any, Literal, get_args

__all__ = ["AnswerFormat", "Presentation", "answer_format", "answer_format_problems"]

type Presentation = Literal["labels", "scores", "spans", "relations", "text"]
"""The shape of an answer's ``value``."""

PRESENTATIONS: tuple[Presentation, ...] = get_args(Presentation.__value__)

_KEY = re.compile(r"[a-z_]+")


def _is_count_or_null(value: object) -> bool:
    return value is None or (isinstance(value, int) and not isinstance(value, bool) and value >= 1)


def _is_boolean(value: object) -> bool:
    return isinstance(value, bool)


def _is_field_or_null(value: object) -> bool:
    return value is None or (isinstance(value, str) and _KEY.fullmatch(value) is not None)


type _Check = tuple[Callable[[object], bool], str]

_MAX_PATHS: _Check = (_is_count_or_null, "is not a positive integer or null")
_POSITIONS: _Check = (_is_boolean, "is not a boolean")
_OVERLAP: _Check = (_is_field_or_null, "is not a settings field key or null")

_RULES: Mapping[Presentation, Mapping[str, _Check]] = {
    "labels": {"max_paths": _MAX_PATHS},
    "scores": {},
    "spans": {"positions_required": _POSITIONS, "overlap_setting": _OVERLAP},
    "relations": {},
    "text": {},
}
"""The rules of each shape, every one of them required, with what a wrong value is not."""


@dataclass(frozen=True, slots=True)
class AnswerFormat:
    """The registered shape and rules of one output type's answer.

    Attributes:
        presentation: The shape of the value.
        max_paths: ``labels``: the most labels one answer may have; ``None`` when the
            task's settings decide.
        positions_required: ``spans``: whether every span needs ``start`` and ``end``.
        overlap_setting: ``spans``: the settings field that says whether spans may overlap;
            ``None`` when they never may.
    """

    presentation: Presentation
    max_paths: int | None = None
    positions_required: bool = False
    overlap_setting: str | None = None


def _is_unregistered(entry: Mapping[str, Any]) -> bool:
    """Return whether an entry registers neither part, as hand-made catalogs of tests do.

    Such an entry loads, and asking the catalog for its answer format is refused. The shipped
    file registers every output type (``tests/unit/task/test_output_types.py``).
    """
    return "presentation" not in entry and "answer_rules" not in entry


def answer_format_problems(entry: Mapping[str, Any]) -> list[str]:
    """Return what is wrong with ``presentation`` and ``answer_rules`` of one raw entry."""
    if _is_unregistered(entry):
        return []
    presentation = entry.get("presentation")
    if not isinstance(presentation, str) or presentation not in PRESENTATIONS:
        return [f"has a presentation that is not one of {', '.join(PRESENTATIONS)}"]
    rules = entry.get("answer_rules")
    if not isinstance(rules, Mapping):
        return ["has answer_rules that are not an object"]
    allowed = _RULES[presentation]
    problems = [
        f"has an answer rule {name!r}, which {presentation} does not take"
        for name in rules
        if name not in allowed
    ]
    for name, (is_valid, wrong) in allowed.items():
        if name not in rules:
            problems.append(f"has no answer rule {name}, which {presentation} needs")
        elif not is_valid(rules[name]):
            problems.append(f"has an answer rule {name} that {wrong}")
    return problems


def answer_format(entry: Mapping[str, Any]) -> AnswerFormat | None:
    """Return the format of an entry without problems; ``None`` when it registers none."""
    if _is_unregistered(entry):
        return None
    return AnswerFormat(presentation=entry["presentation"], **entry["answer_rules"])
