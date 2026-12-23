"""The settings checks of every field kind (task-new-output-settings design D1).

``validate_output_settings`` checks one output type's settings fragment against its
declaration and returns every problem as ``(output type, path, code)``. The rules are
defined per field kind, never per output type, so a new output type built from existing
kinds needs no code (Hard Rule 5). The frontend checker implements the same rules and the
shared case list ``tests/unit/task/output_settings_cases.json`` holds both to the same
answers. ``output_settings`` loads the declarations and re-exports everything here.
"""

import copy
import math
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Literal, TypeGuard, get_args

from app.modules.task.label_tree_rules import COLOR, validate_label_tree
from app.modules.task.schemas import FieldKind, PreviewKind

if TYPE_CHECKING:
    from app.modules.task.output_settings_parts import (
        EntitySourceEntry,
        PrefillEntry,
        TemplateEntry,
    )

__all__ = [
    "DIMENSION_PARTS",
    "FieldEntry",
    "OutputSettingsEntry",
    "ProblemCode",
    "RejectedKeyEntry",
    "SettingsProblem",
    "is_key",
    "is_number",
    "is_positive",
    "validate_output_settings",
]

ProblemCode = Literal[
    "required",
    "wrong_type",
    "blank_item",
    "invalid_color",
    "duplicate_id",
    "too_deep",
    "too_many_nodes",
    "branch_color",
    "not_an_option",
    "below_minimum",
    "not_an_integer",
    "blank_text",
    "too_long",
    "min_not_below_max",
    "step_not_positive",
    "step_exceeds_range",
    "too_few_items",
    "rejected_key",
    "retired_key",
    "unknown_key",
]
"""The problem codes, in the order problems of one field are listed."""

DIMENSION_PARTS = ("name", "min", "max", "step")
"""The four parts of a dimension, in order."""

SettingsPath = tuple[str | int, ...]
_Found = list[tuple[SettingsPath, ProblemCode]]

_RANK = {code: rank for rank, code in enumerate(get_args(ProblemCode))}
_KEY = re.compile(r"[a-z_]+")
_EXACT_PLACES = 20
"""The most decimal places compared exactly; the frontend checker has the same limit."""


def is_key(value: object) -> bool:
    """Return whether ``value`` is a key: lower-case letters and underscores only."""
    return isinstance(value, str) and _KEY.fullmatch(value) is not None


def is_number(value: object) -> TypeGuard[int | float]:
    """Return whether ``value`` is a number a finite double can hold; a boolean is not one."""
    if not isinstance(value, int | float) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def is_positive(value: object) -> bool:
    """Return whether ``value`` is an integer above zero; a boolean is not one."""
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


@dataclass(frozen=True)
class SettingsProblem:
    """One problem of a settings fragment.

    Attributes:
        output_type: The output type's key.
        path: Where the problem is, starting from a key of the fragment, e.g.
            ``("dimensions", 1, "step")``; empty when the fragment is not an object.
        code: What is wrong.
    """

    output_type: str
    path: SettingsPath
    code: ProblemCode


@dataclass(frozen=True)
class FieldEntry:
    """One declared settings field; immutable.

    Attributes:
        key: The fragment key; for a ``dimension`` only the panel's identifier.
        kind: Decides the editor, the value's shape and the checks.
        required: Whether the field must have a value.
        labels: The label in each supported language.
        hints: The hint in each supported language, or ``None``.
        texts: The other localized parameters (``addLabel``, ``placeholder``), each in
            every supported language or ``None``.
        constraints: The check parameters named as in the response (``maxLength``,
            ``minimum``, ``integer``, ``minItems``, ``dimensionKeys``).
        options: A ``choice``'s option values in order, each with its labels.
        default: The default value; a ``text`` default holds one text per language.
        max_depth: A ``label_tree``'s most levels, the roots being level 1.
        max_nodes: A ``label_tree``'s most nodes in the whole tree.
        max_text_length: A ``label_tree``'s most code points of a node's id and of its name.
    """

    key: str
    kind: FieldKind
    required: bool
    labels: Mapping[str, str]
    hints: Mapping[str, str] | None = None
    texts: Mapping[str, Mapping[str, str] | None] = field(default_factory=dict)
    constraints: Mapping[str, Any] = field(default_factory=dict)
    options: Mapping[str, Mapping[str, str]] = field(default_factory=dict)
    default: Any = None
    max_depth: int | None = None
    max_nodes: int | None = None
    max_text_length: int | None = None

    def default_for(self, locale: str) -> Any:
        """Return a fresh copy of the default; a ``text`` default in ``locale``.

        Raises:
            KeyError: A ``text`` default has no text in ``locale``.
        """
        if self.kind == "text":
            return self.default[locale]
        return copy.deepcopy(self.default)

    def settings_keys(self) -> tuple[str, ...]:
        """Return the fragment keys the field holds: four for a ``dimension``, else its key."""
        if self.kind == "dimension":
            keys = self.constraints["dimensionKeys"]
            return tuple(str(keys[part]) for part in DIMENSION_PARTS)
        return (self.key,)


@dataclass(frozen=True)
class RejectedKeyEntry:
    """A key a fragment must not carry, with what to tell the creator in each language."""

    key: str
    messages: Mapping[str, str]


@dataclass(frozen=True)
class OutputSettingsEntry:
    """One output type's settings declaration; immutable.

    Attributes:
        key: The output-type catalog key.
        preview: The preview interaction.
        renders_input: Whether its preview shows the input itself.
        renders_evidence: Whether its preview shows the background reference on top.
        shows_preview_title: Whether its preview card has the output type's name.
        preview_order: Its place among the previews, smaller first; never tied.
        fields: Its own fields in panel order, without the shared ones.
        rejected_keys: Keys a fragment carrying them is wrong for.
        retired_keys: Old keys removed when settings are read in.
        always_on_keys: Its boolean fields, shared ones included, that cannot be turned off.
        template: Its default template, or ``None`` when its defaults are the template.
        prefill: What it takes from a dataset, or ``None`` when it takes nothing.
        entity_source: Where its entities can come from, or ``None``.
    """

    key: str
    preview: PreviewKind
    renders_input: bool
    renders_evidence: bool
    shows_preview_title: bool
    preview_order: int
    fields: tuple[FieldEntry, ...]
    rejected_keys: tuple[RejectedKeyEntry, ...]
    retired_keys: tuple[str, ...]
    always_on_keys: tuple[str, ...] = ()
    template: "TemplateEntry | None" = None
    prefill: "PrefillEntry | None" = None
    entity_source: "EntitySourceEntry | None" = None


def _empty(field: FieldEntry, path: SettingsPath) -> _Found:
    return [(path, "required")] if field.required else []


def _name(path: SettingsPath, item: Mapping[str, Any], blank: ProblemCode) -> _Found:
    name = item.get("name")
    if not isinstance(name, str):
        return [((*path, "name"), "wrong_type")]
    return [((*path, "name"), blank)] if not name.strip() else []


def _label(path: SettingsPath, item: object) -> _Found:
    if not isinstance(item, Mapping):
        return [(path, "wrong_type")]
    found = _name(path, item, "blank_item")
    color = item.get("color")
    if not isinstance(color, str):
        return [*found, ((*path, "color"), "wrong_type")]
    return found if COLOR.fullmatch(color) else [*found, ((*path, "color"), "invalid_color")]


def _label_list(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not isinstance(value, list):
        return [(path, "wrong_type")]
    found = [p for i, item in enumerate(value) for p in _label((*path, i), item)]
    return found if value else _empty(field, path)


def _label_tree(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    found = validate_label_tree(field, path, value)
    return found if value != [] else _empty(field, path)


def _tag_list(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not isinstance(value, list):
        return [(path, "wrong_type")]
    found: _Found = []
    for index, tag in enumerate(value):
        if not isinstance(tag, str):
            found.append(((*path, index), "wrong_type"))
        elif not tag.strip():
            found.append(((*path, index), "blank_item"))
    return found if value else _empty(field, path)


def _choice(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not isinstance(value, str):
        return [(path, "wrong_type")]
    return [] if value in field.options else [(path, "not_an_option")]


def _boolean(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    return [] if isinstance(value, bool) else [(path, "wrong_type")]


def _number(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not is_number(value):
        return [(path, "wrong_type")]
    number = float(value)
    minimum = field.constraints.get("minimum")
    found: _Found = []
    if minimum is not None and number < minimum:
        found.append((path, "below_minimum"))
    if field.constraints.get("integer") and not number.is_integer():
        found.append((path, "not_an_integer"))
    return found


def _text(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not isinstance(value, str):
        return [(path, "wrong_type")]
    found: _Found = []
    if field.required and not value.strip():
        found.append((path, "blank_text"))
    limit = field.constraints.get("maxLength")
    if limit is not None and len(value) > limit:
        found.append((path, "too_long"))
    return found


def _part(part: str, value: object) -> ProblemCode | None:
    if value is None:
        return "required"
    if part == "name":
        if not isinstance(value, str):
            return "wrong_type"
        return None if value.strip() else "blank_text"
    return None if is_number(value) else "wrong_type"


def _scaled(low: float, high: float, step: float) -> tuple[int, int, int] | None:
    """Return the three numbers as integers of one scale, so 0.3 minus 0.1 is exactly 0.2.

    Each is read from its shortest decimal text, which JavaScript writes with the same
    digits. ``None`` when one has more than ``_EXACT_PLACES`` decimal places.
    """
    numbers = [Decimal(repr(float(value))).normalize() for value in (low, high, step)]
    places = max(0, *(-int(number.as_tuple().exponent) for number in numbers))
    if places > _EXACT_PLACES:
        return None
    scaled = [int(number.scaleb(places)) for number in numbers]
    return scaled[0], scaled[1], scaled[2]


def _range_problem(low: float, high: float, step: float) -> tuple[str, ProblemCode] | None:
    """Return the part and the code of what is wrong with a range, at most one problem."""
    low, high, step = _scaled(low, high, step) or (float(low), float(high), float(step))
    if low >= high:
        return "min", "min_not_below_max"
    return ("step", "step_exceeds_range") if step > high - low else None


def _dimension(path: SettingsPath, values: Mapping[str, Any], keys: Mapping[str, str]) -> _Found:
    found: _Found = []
    for part in DIMENSION_PARTS:
        code = _part(part, values.get(keys[part]))
        if code is not None:
            found.append(((*path, keys[part]), code))
    low, high, step = (values.get(keys[part]) for part in ("min", "max", "step"))
    if is_number(low) and is_number(high):
        problem = _range_problem(low, high, step if is_number(step) else 0)
        if problem is not None:
            found.append(((*path, keys[problem[0]]), problem[1]))
    if is_number(step) and step <= 0:
        found.append(((*path, keys["step"]), "step_not_positive"))
    return found


def _dimension_list(field: FieldEntry, path: SettingsPath, value: object) -> _Found:
    if not isinstance(value, list):
        return [(path, "wrong_type")]
    found: _Found = []
    if len(value) < field.constraints.get("minItems", 1):
        found.append((path, "too_few_items"))
    parts = {part: part for part in DIMENSION_PARTS}
    for index, item in enumerate(value):
        if isinstance(item, Mapping):
            found.extend(_dimension((*path, index), item, parts))
        else:
            found.append(((*path, index), "wrong_type"))
    return found


_KIND_CHECKS: Mapping[str, Callable[[FieldEntry, SettingsPath, object], _Found]] = {
    "label_list": _label_list,
    "label_tree": _label_tree,
    "tag_list": _tag_list,
    "choice": _choice,
    "boolean": _boolean,
    "number": _number,
    "text": _text,
    "dimension_list": _dimension_list,
}


def _check_field(field: FieldEntry, settings: Mapping[str, Any]) -> _Found:
    if field.kind == "dimension":
        keys = field.constraints["dimensionKeys"]
        if not field.required and not any(keys[part] in settings for part in DIMENSION_PARTS):
            return []
        return _dimension((), settings, keys)
    path: SettingsPath = (field.key,)
    value = settings.get(field.key)
    if value is not None:
        return _KIND_CHECKS[field.kind](field, path, value)
    if field.required:
        return [(path, "too_few_items" if field.kind == "dimension_list" else "required")]
    if field.key not in settings or field.kind == "number":
        return []
    return [(path, "wrong_type")]


def _entity_source(entry: OutputSettingsEntry, settings: Mapping[str, Any]) -> _Found:
    source = entry.entity_source
    if source is None or source.key not in settings:
        return []
    return [] if settings[source.key] == source.output_type else [((source.key,), "not_an_option")]


def _settings_level(
    entry: OutputSettingsEntry, declared: set[str], settings: Mapping[str, Any]
) -> _Found:
    extra = [key for key in settings if key not in declared]
    rejected = {item.key for item in entry.rejected_keys}
    retired = set(entry.retired_keys)
    return [
        *[((key,), "rejected_key") for key in extra if key in rejected],
        *[((key,), "retired_key") for key in extra if key in retired and key not in rejected],
        *[((key,), "unknown_key") for key in extra if key not in rejected | retired],
    ]


def validate_output_settings(
    entry: OutputSettingsEntry, common: tuple[FieldEntry, ...], settings: object
) -> list[SettingsProblem]:
    """Check one output type's settings fragment against its declaration.

    A pure function: it does not change ``settings`` and raises nothing.

    Args:
        entry: The output type's declaration.
        common: The shared fields, checked after its own.
        settings: The fragment, normally a JSON object.

    Returns:
        Every problem: by field in declaration order, the problems of one field in
        ``ProblemCode`` order; then an entity-source key not holding the source output
        type (``not_an_option``); then rejected, retired and unknown keys, each in the
        fragment's key order. Empty when there is none.
    """
    if not isinstance(settings, Mapping):
        return [SettingsProblem(entry.key, (), "wrong_type")]
    fields = (*entry.fields, *common)
    found: _Found = []
    for item in fields:
        found.extend(sorted(_check_field(item, settings), key=lambda problem: _RANK[problem[1]]))
    found.extend(_entity_source(entry, settings))
    declared = {key for item in fields for key in item.settings_keys()}
    if entry.entity_source is not None:
        declared.add(entry.entity_source.key)
    found.extend(_settings_level(entry, declared, settings))
    return [SettingsProblem(entry.key, path, code) for path, code in found]
