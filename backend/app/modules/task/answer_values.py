"""The shape of an annotation answer and what is wrong with one (annotation-history D7).

The shapes, the keys, the unit of positions and the merge keys are defined in the data table
dictionary (§``annotation_record``, 「``answer_payload`` 的結構」); this module checks them.
Which shape and which rules an output type has comes from the catalog, never from its name
(Hard Rule 5). Names that people choose, such as labels and dimensions, are only ever values,
so a check for protected content can look at the keys alone.

``start`` and ``end`` count Unicode code points, as ``len`` does, and ``end`` is not included.

What needs the settings or the source text is checked elsewhere: whether a label exists, the
range of a score, the length of a text, whether spans overlap and whether a position is inside
the source. Nothing here reads the database.
"""

import math
from collections.abc import Callable, Hashable, Mapping
from dataclasses import dataclass
from typing import Any, Literal

from app.modules.task.answer_formats import AnswerFormat, Presentation
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog

__all__ = [
    "AnswerProblem",
    "AnswerProblemCode",
    "answer_entries",
    "check_answer_payload",
    "dimension_names",
    "entry_value",
    "is_encodable",
    "merge_key",
    "position",
    "value_of",
]

type AnswerProblemCode = Literal[
    "invalid_shape", "duplicate", "unknown_option", "required", "bypass_reason_required"
]
"""What can be wrong; the meaning of each is in ``api-contract.md`` §檢查作答的形狀."""


@dataclass(frozen=True, slots=True)
class AnswerProblem:
    """One thing that is wrong with an answer.

    Attributes:
        code: What is wrong.
        position: Where, from ``outputs`` down, in the stored key names and counting from 0,
            such as ``outputs.1.value.spans.0``. It never holds anything a person wrote: a key
            too many is reported at the layer that holds it.
    """

    code: AnswerProblemCode
    position: str


_OUTPUT_KEYS = frozenset({"kind", "value", "bypassed", "bypass_reason"})
_SCORE_KEYS = frozenset({"dimension", "value"})
_PLACE_KEYS = frozenset({"text", "start", "end", "segment", "utterance"})
_PART_KEYS = _PLACE_KEYS | {"label"}
_RELATION_PARTS = ("subject", "relation", "object")


def _has_keys(value: object, required: frozenset[str], optional: frozenset[str]) -> bool:
    return isinstance(value, dict) and required <= value.keys() <= required | optional


def is_encodable(text: str) -> bool:
    """Return whether ``text`` can be stored and sent: it holds no half of a surrogate pair.

    JSON can write such a half alone, and Python keeps it. SQLite would store it inside an
    answer, PostgreSQL refuses it, and no response could carry it afterwards.
    """
    return not any("\ud800" <= character <= "\udfff" for character in text)


def _is_text(value: object) -> bool:
    return isinstance(value, str) and is_encodable(value)


def _is_filled(value: object) -> bool:
    return value != "" and _is_text(value)


def _is_whole(value: object, minimum: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= minimum


def _is_finite(value: object) -> bool:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _is_path(item: Any) -> bool:
    return isinstance(item, list) and item != [] and all(_is_filled(name) for name in item)


def _is_score(item: Any) -> bool:
    return (
        _has_keys(item, _SCORE_KEYS, frozenset())
        and _is_filled(item["dimension"])
        and _is_finite(item["value"])
    )


def _is_placed(part: Mapping[str, Any], positions_required: bool) -> bool:
    """Return whether the place keys of a part fit together.

    A piece of a pair names its segment only with a position, a piece of a conversation always
    names its utterance, and no source is both.
    """
    if ("start" in part) != ("end" in part) or ("segment" in part and "utterance" in part):
        return False
    if "utterance" in part and not _is_whole(part["utterance"], 1):
        return False
    if "start" not in part:
        return not positions_required and "segment" not in part
    in_order = _is_whole(part["start"], 0) and _is_whole(part["end"], 1)
    if "segment" in part and not _is_whole(part["segment"], 0):
        return False
    return in_order and part["start"] < part["end"]


def _is_part(part: Any, required: frozenset[str], optional: frozenset[str]) -> bool:
    return (
        _has_keys(part, required, optional)
        and _is_filled(part["text"])
        and ("label" not in part or _is_filled(part["label"]))
    )


def _is_span(item: Any, positions_required: bool) -> bool:
    required = frozenset({"label", "text"})
    return _is_part(item, required, _PART_KEYS) and _is_placed(item, positions_required)


def _is_relation(item: Any) -> bool:
    if not _has_keys(item, frozenset(_RELATION_PARTS), frozenset({"type"})):
        return False
    if "type" in item and not _is_filled(item["type"]):
        return False
    text = frozenset({"text"})
    return all(
        _is_part(item[name], text, _PLACE_KEYS if name == "relation" else _PART_KEYS)
        and _is_placed(item[name], False)
        for name in _RELATION_PARTS
    )


def position(part: Mapping[str, Any]) -> tuple[int | None, int | None, int, int] | None:
    """Return where a span or a part of a relation is: its text and its range.

    The text is named by its segment or its utterance; ``None`` is returned for a part without a
    place, whatever its words are.
    """
    if "start" not in part:
        return None
    return part.get("segment"), part.get("utterance"), part["start"], part["end"]


def _place(part: Mapping[str, Any]) -> tuple[Hashable, ...]:
    """Return what tells where a part is: its position, or its text when it has none."""
    return position(part) or (part.get("segment"), part.get("utterance"), part["text"])


_MERGE_KEYS: Mapping[Presentation, Callable[[Any], tuple[Hashable, ...]]] = {
    "labels": tuple,
    "scores": lambda score: (score["dimension"],),
    "spans": lambda span: (_place(span), span["label"]),
    "relations": lambda item: (
        _place(item["subject"]),
        _place(item["relation"]),
        item.get("type"),
        _place(item["object"]),
    ),
}
"""What makes two entries of one output type the same one; a free text has no entries."""


def merge_key(presentation: Presentation, entry: Any) -> tuple[Hashable, ...]:
    """Return the key by which two entries of one output type are the same one.

    Args:
        presentation: The shape of the output type; not ``text``, which has no entries.
        entry: One path, score, span or relation that passed ``check_answer_payload``.

    Returns:
        A key to compare or to look up by; what is in it may change.

    Raises:
        KeyError: ``presentation`` has no entries, or ``entry`` is not one of its shape.
    """
    return _MERGE_KEYS[presentation](entry)


_LIST_KEYS: Mapping[Presentation, str] = {
    "labels": "paths",
    "scores": "scores",
    "spans": "spans",
    "relations": "triples",
}


def answer_entries(presentation: Presentation, value: Mapping[str, Any]) -> list[Any]:
    """Return the entries of the value of one output type: paths, scores, spans or relations.

    Args:
        presentation: The shape of the output type; not ``text``, which has no entries.
        value: A value that passed ``check_answer_payload``.

    Raises:
        KeyError: ``presentation`` has no entries, or ``value`` is not of its shape.
    """
    entries: list[Any] = value[_LIST_KEYS[presentation]]
    return entries


def entry_value(presentation: Presentation, entry: Any) -> dict[str, Any]:
    """Return the value that has this one entry and nothing else; see ``answer_entries``."""
    return value_of(presentation, [entry])


def value_of(presentation: Presentation, entries: list[Any]) -> dict[str, Any]:
    """Return the value that has these entries, which may be none; see ``answer_entries``."""
    return {_LIST_KEYS[presentation]: entries}


def _is_entry(answer: AnswerFormat, item: object) -> bool:
    if answer.presentation == "labels":
        return _is_path(item)
    if answer.presentation == "scores":
        return _is_score(item)
    if answer.presentation == "spans":
        return _is_span(item, answer.positions_required)
    return _is_relation(item)


@dataclass(frozen=True, slots=True)
class _Conditions:
    """What the action that writes the answer asks of it."""

    draft: bool
    bypass_reason_required: bool
    empty_lists_allowed: bool


def _check_entries(
    where: str, answer: AnswerFormat, entries: list[Any], names: tuple[str, ...] | None
) -> tuple[list[AnswerProblem], bool]:
    """Return the problems of a value's entries and whether any of them has a wrong shape."""
    problems: list[AnswerProblem] = []
    seen: set[tuple[Hashable, ...]] = set()
    misshapen = False
    for index, item in enumerate(entries):
        position = f"{where}.{index}"
        if not _is_entry(answer, item):
            misshapen = True
            problems.append(AnswerProblem("invalid_shape", position))
            continue
        key = merge_key(answer.presentation, item)
        if key in seen:
            problems.append(AnswerProblem("duplicate", position))
        elif names is not None and item["dimension"] not in names:
            problems.append(AnswerProblem("unknown_option", position))
        seen.add(key)
    return problems, misshapen


def _check_list(
    where: str,
    answer: AnswerFormat,
    value: Any,
    names: tuple[str, ...] | None,
    conditions: _Conditions,
) -> list[AnswerProblem]:
    name = _LIST_KEYS[answer.presentation]
    if not _has_keys(value, frozenset({name}), frozenset()):
        return [AnswerProblem("invalid_shape", f"{where}.value")]
    entries, position = answer_entries(answer.presentation, value), f"{where}.value.{name}"
    if not isinstance(entries, list) or (answer.presentation == "scores" and not entries):
        return [AnswerProblem("invalid_shape", position)]
    problems, misshapen = _check_entries(position, answer, entries, names)
    if answer.max_paths is not None and len(entries) > answer.max_paths:
        problems.insert(0, AnswerProblem("invalid_shape", position))
    if conditions.draft:
        return problems
    given = {item["dimension"] for item in entries} if names is not None and not misshapen else ()
    incomplete = names is not None and not misshapen and not set(names) <= set(given)
    if incomplete or (not entries and not conditions.empty_lists_allowed):
        problems.append(AnswerProblem("required", where))
    return problems


def _check_text(where: str, value: Any, conditions: _Conditions) -> list[AnswerProblem]:
    if not _has_keys(value, frozenset({"text"}), frozenset()):
        return [AnswerProblem("invalid_shape", f"{where}.value")]
    if not _is_text(value["text"]):
        return [AnswerProblem("invalid_shape", f"{where}.value.text")]
    if conditions.draft or value["text"].strip():
        return []
    return [AnswerProblem("required", where)]


def _check_bypass(where: str, output: Any, conditions: _Conditions) -> list[AnswerProblem]:
    if output["value"] is not None:
        return [AnswerProblem("invalid_shape", f"{where}.value")]
    if conditions.bypass_reason_required and not output["bypass_reason"].strip():
        return [AnswerProblem("bypass_reason_required", f"{where}.bypass_reason")]
    return []


def _check_output(
    where: str,
    output: Any,
    catalog: OutputTypeCatalog,
    expected_dimensions: Mapping[str, tuple[str, ...]] | None,
    conditions: _Conditions,
) -> list[AnswerProblem]:
    if not _has_keys(output, _OUTPUT_KEYS, frozenset()):
        return [AnswerProblem("invalid_shape", where)]
    kind = output["kind"]
    if not isinstance(kind, str) or not catalog.is_known(kind):
        return [AnswerProblem("invalid_shape", f"{where}.kind")]
    if not isinstance(output["bypassed"], bool):
        return [AnswerProblem("invalid_shape", f"{where}.bypassed")]
    if not _is_text(output["bypass_reason"]):
        return [AnswerProblem("invalid_shape", f"{where}.bypass_reason")]
    if output["bypassed"]:
        return _check_bypass(where, output, conditions)
    if output["bypass_reason"]:
        return [AnswerProblem("invalid_shape", f"{where}.bypass_reason")]
    if output["value"] is None:
        return [] if conditions.draft else [AnswerProblem("required", where)]
    answer = catalog.answer_format(kind)
    if answer.presentation == "text":
        return _check_text(where, output["value"], conditions)
    names = None
    if answer.presentation == "scores" and expected_dimensions is not None:
        names = expected_dimensions[kind]
    return _check_list(where, answer, output["value"], names, conditions)


def check_answer_payload(
    payload: object,
    catalog: OutputTypeCatalog,
    *,
    draft: bool,
    bypass_reason_required: bool,
    empty_lists_allowed: bool,
    expected_dimensions: Mapping[str, tuple[str, ...]] | None,
    expected_outputs: tuple[str, ...] | None,
) -> tuple[AnswerProblem, ...]:
    """Return everything that is wrong with an answer, in its own order.

    The shape is the same for whoever writes the answer; the five conditions are not, so none
    of them has a default (``api-contract.md`` lists them by action).

    Args:
        payload: The whole answer, ``{"outputs": [...]}``, of any type. A value agreed for one
            point in dispute is passed as an answer with that one output.
        catalog: The output types.
        draft: Whether an answer that is not begun or not complete is fine.
        bypass_reason_required: Whether bypassing an output type needs a reason; blanks are none.
        empty_lists_allowed: Whether labels, spans and relations may be none at all.
        expected_dimensions: The dimensions each scoring output type has in the settings of the
            run (``dimension_names``); ``None`` only for one point in dispute, whose value has
            the one dimension it is about.
        expected_outputs: The output types in the settings of the run, in their order. A draft
            has them all too: one that is not begun is there without a value. ``None`` only for
            one point in dispute.

    Returns:
        One problem per fault; empty when the answer can be stored.

    Raises:
        ValueError: The answer has a scoring output type of the settings that
            ``expected_dimensions`` does not name. That is a mistake of the caller.
    """
    if not isinstance(payload, dict) or not isinstance(payload.get("outputs"), list):
        return (AnswerProblem("invalid_shape", "outputs"),)
    outputs = payload["outputs"]
    kinds = tuple(_kind_of(output) for output in outputs)
    problems = [] if len(payload) == 1 else [AnswerProblem("invalid_shape", "outputs")]
    _check_expected(kinds, catalog, expected_dimensions, expected_outputs)
    if expected_outputs is None:
        if not outputs and not draft:
            problems.append(AnswerProblem("required", "outputs"))
    elif None not in kinds and not set(expected_outputs) <= set(kinds):
        problems.append(AnswerProblem("invalid_shape", "outputs"))
    conditions = _Conditions(draft, bypass_reason_required, empty_lists_allowed)
    for index, output in enumerate(outputs):
        where = f"outputs.{index}"
        problems.extend(
            _check_kind(where, kinds, index, catalog, expected_outputs)
            or _check_output(where, output, catalog, expected_dimensions, conditions)
        )
    return tuple(problems)


def _kind_of(output: Any) -> str | None:
    kind = output.get("kind") if isinstance(output, dict) else None
    return kind if isinstance(kind, str) else None


def _check_kind(
    where: str,
    kinds: tuple[str | None, ...],
    index: int,
    catalog: OutputTypeCatalog,
    expected_outputs: tuple[str, ...] | None,
) -> list[AnswerProblem]:
    """Return what is wrong with an output's place in the answer, whatever it holds."""
    kind, before = kinds[index], kinds[:index]
    if kind is None:
        return []
    if kind in before:
        return [AnswerProblem("duplicate", where)]
    if expected_outputs is None or not catalog.is_known(kind):
        return []
    if kind not in expected_outputs:
        return [AnswerProblem("unknown_option", f"{where}.kind")]
    later = expected_outputs[expected_outputs.index(kind) :]
    return [AnswerProblem("invalid_shape", where)] if set(before) & set(later) else []


def _check_expected(
    kinds: tuple[str | None, ...],
    catalog: OutputTypeCatalog,
    expected_dimensions: Mapping[str, tuple[str, ...]] | None,
    expected_outputs: tuple[str, ...] | None,
) -> None:
    """Raise when the caller gave no dimensions for a scoring output type of the settings."""
    if expected_dimensions is None:
        return
    for kind in kinds:
        if kind is None or not catalog.is_known(kind) or kind in expected_dimensions:
            continue
        if expected_outputs is not None and kind not in expected_outputs:
            continue
        if catalog.answer_format(kind).presentation == "scores":
            raise ValueError("a scoring output type of the answer has no expected dimensions")


def dimension_names(
    config: Mapping[str, Any], settings: OutputSettingsCatalog = OUTPUT_SETTINGS_CATALOG
) -> Mapping[str, tuple[str, ...]]:
    """Return the names of the dimensions each output type of a configuration has.

    Only the fields that ``output_settings.json`` declares as ``dimension`` or
    ``dimension_list`` are read, whatever the output type is called.

    Args:
        config: A stored configuration (``task_config_version.config_payload``), normally the
            version frozen with the run the answer belongs to.
        settings: The declarations; the shipped ones by default.

    Returns:
        One entry per output type that has such a field, with the names in settings order. A
        name that is not filled in is left out.

    Raises:
        KeyError: The configuration has an output type without a declaration.
    """
    found: dict[str, tuple[str, ...]] = {}
    fragments: Mapping[str, Any] = config.get("output_configs") or {}
    for key in config["outputs"]:
        fragment = fragments.get(key) or {}
        names: list[Any] = []
        scored = False
        for field in settings.declaration(key).fields:
            if field.kind == "dimension":
                scored = True
                names.append(fragment.get(field.constraints["dimensionKeys"]["name"]))
            elif field.kind == "dimension_list":
                scored = True
                names.extend(item.get("name") for item in fragment.get(field.key) or [])
        if scored:
            found[key] = tuple(name for name in names if name)
    return found
