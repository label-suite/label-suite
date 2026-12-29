"""The step-two declarations of an output type (task-new-preview-advanced system-design).

Besides its fields, an output type in ``output_settings.json`` declares ``alwaysOnKeys``
(the switches that cannot be turned off) and may declare a ``template``
(one settings fragment whose ``text`` values hold every language), a ``prefill`` (the
dataset shapes it takes and the field those shapes seed) and an ``entitySource`` (the
output type its entities can come from, and the fragment key recording it). The readers
here only collect problems as text, as ``output_settings._Reader`` does, so every problem
of the whole file is raised together and the service does not start.
"""

import copy
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any, get_args

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.answer_formats import SETTINGS_RULES
from app.modules.task.output_settings_rules import (
    DIMENSION_PARTS,
    FieldEntry,
    OutputSettingsEntry,
    is_key,
    validate_output_settings,
)
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.schemas import PrefillShape

__all__ = [
    "EntitySourceEntry",
    "PrefillEntry",
    "TemplateEntry",
    "check_answer_rules",
    "check_entity_sources",
    "check_template",
    "default_settings",
    "read_always_on",
    "read_entity_source",
    "read_prefill",
    "read_template",
]

_SHAPES: tuple[str, ...] = get_args(PrefillShape.__value__)
_LIMITED = frozenset({"label_list", "label_paths"})
"""The shapes whose records select nodes, so a selection limit can apply to them."""
_SEEDABLE: Mapping[str, str] = {
    "label": "label_list",
    "label_list": "label_tree",
    "label_paths": "label_tree",
    "triples": "tag_list",
    "number_map": "dimension_list",
}
"""The field kind each shape can seed; a shape not listed seeds nothing."""


@dataclass(frozen=True)
class TemplateEntry:
    """An output type's default template; immutable.

    Attributes:
        settings: The fragment as declared; a ``text`` field's value holds one text per
            supported language.
        text_keys: The fragment keys of the output type's ``text`` fields.
    """

    settings: Mapping[str, Any]
    text_keys: tuple[str, ...]

    def settings_for(self, locale: str) -> dict[str, Any]:
        """Return a fresh copy of the fragment with every ``text`` value in ``locale``.

        A ``text`` value that does not hold one text per language is kept as declared.
        """
        settings = copy.deepcopy(dict(self.settings))
        for key in self.text_keys:
            value = settings.get(key)
            if isinstance(value, Mapping) and locale in value:
                settings[key] = value[locale]
        return settings


@dataclass(frozen=True)
class PrefillEntry:
    """What an output type takes from a dataset.

    Attributes:
        shapes: The dataset shapes it takes, at least one, none repeated.
        seeds: The own field key the shapes seed, or ``None`` when they seed no setting.
        selection_limit: The own ``number`` field holding how many nodes one record may
            select, or ``None`` when the data is not checked against such a limit.
    """

    shapes: tuple[PrefillShape, ...]
    seeds: str | None
    selection_limit: str | None = None


@dataclass(frozen=True)
class EntitySourceEntry:
    """Where an output type's entities can come from.

    Attributes:
        key: The fragment key recording the source; never a field, rejected or retired key.
        output_type: The source output type's key; never the output type itself.
    """

    key: str
    output_type: str


def default_settings(
    entry: OutputSettingsEntry, common: tuple[FieldEntry, ...], locale: str
) -> dict[str, Any]:
    """Return the default settings fragment of one output type in ``locale``.

    Args:
        entry: The output type's declaration.
        common: The shared fields, added after its own.
        locale: A supported language; it picks the default of ``text`` fields.

    Returns:
        A fresh fragment; a ``dimension`` field spreads into its four keys.

    Raises:
        KeyError: ``locale`` is not supported.
    """
    settings: dict[str, Any] = {}
    for field in (*entry.fields, *common):
        value = field.default_for(locale)
        if field.kind == "dimension":
            keys = field.constraints["dimensionKeys"]
            settings.update({keys[part]: value[part] for part in DIMENSION_PARTS})
        else:
            settings[field.key] = value
    return settings


def _keys(where: str, raw: Mapping[str, Any], allowed: set[str], problems: list[str]) -> None:
    problems.extend(f"{where} {name} is not allowed" for name in sorted(set(raw) - allowed))


def read_template(
    where: str, raw: object, fields: Iterable[FieldEntry], problems: list[str]
) -> TemplateEntry | None:
    """Read a ``template``; ``None`` when it is absent or not an object (a problem)."""
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        problems.append(f"{where} template is not an object")
        return None
    texts = tuple(field.key for field in fields if field.kind == "text")
    for key in texts:
        value = raw.get(key)
        if key in raw and not (
            isinstance(value, Mapping)
            and all(isinstance(value.get(locale), str) for locale in SUPPORTED_LOCALES)
        ):
            problems.append(f"{where} template {key} is not text in every language")
    return TemplateEntry(settings=copy.deepcopy(dict(raw)), text_keys=texts)


def read_always_on(
    where: str,
    raw: object,
    fields: Iterable[FieldEntry],
    template: TemplateEntry | None,
    problems: list[str],
) -> tuple[str, ...]:
    """Read ``alwaysOnKeys``, which every output type declares, if only as an empty list.

    Each key must be one of ``fields`` (its own and the shared ones) of kind ``boolean``,
    may appear once, and must be on by default and in the template.
    """
    if not isinstance(raw, list):
        problems.append(f"{where} alwaysOnKeys is not a list")
        return ()
    defaults = {field.key: field.default for field in fields if field.kind == "boolean"}
    keys: list[str] = []
    for key in raw:
        name = f"{where} alwaysOnKeys {key!r}"
        if not isinstance(key, str) or key not in defaults:
            problems.append(f"{name} is not one of its boolean field keys")
            continue
        if key in keys:
            problems.append(f"{name} repeats")
            continue
        keys.append(key)
        if defaults[key] is not True:
            problems.append(f"{name} is not on by default")
        if template is not None and template.settings.get(key) is not True:
            problems.append(f"{name} is not on in its template")
    return tuple(keys)


def _shapes(where: str, raw: object, problems: list[str]) -> tuple[PrefillShape, ...]:
    if not isinstance(raw, list) or not raw:
        problems.append(f"{where} prefill shapes is not a non-empty list")
        return ()
    shapes: list[PrefillShape] = []
    for value in raw:
        if value not in _SHAPES:
            problems.append(f"{where} prefill shape {value!r} is not in the closed set")
        elif value in shapes:
            problems.append(f"{where} prefill shape {value!r} repeats")
        else:
            shapes.append(value)
    return tuple(shapes)


def read_prefill(
    where: str, raw: object, fields: Iterable[FieldEntry], problems: list[str]
) -> PrefillEntry | None:
    """Read a ``prefill``; ``None`` when it is absent or not an object (a problem).

    ``seeds`` must be ``None`` or one of the output type's own field keys, and every
    declared shape must be able to seed that field's kind. ``selectionLimit`` must be
    ``None`` or one of its own ``number`` field keys, and only with a list shape.
    """
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        problems.append(f"{where} prefill is not an object")
        return None
    _keys(f"{where} prefill", raw, {"shapes", "seeds", "selectionLimit"}, problems)
    shapes = _shapes(where, raw.get("shapes"), problems)
    kinds = {field.key: field.kind for field in fields}
    limit = _selection_limit(where, raw.get("selectionLimit"), shapes, kinds, problems)
    seeds = raw.get("seeds")
    if seeds is None:
        return PrefillEntry(shapes=shapes, seeds=None, selection_limit=limit)
    if not isinstance(seeds, str) or seeds not in kinds:
        problems.append(f"{where} prefill seeds {seeds!r} is not one of its own field keys")
        return PrefillEntry(shapes=shapes, seeds=None, selection_limit=limit)
    for shape in shapes:
        if _SEEDABLE.get(shape) != kinds[seeds]:
            problems.append(f"{where} prefill shape {shape!r} cannot seed {kinds[seeds]} {seeds!r}")
    return PrefillEntry(shapes=shapes, seeds=seeds, selection_limit=limit)


def _selection_limit(
    where: str,
    raw: object,
    shapes: tuple[PrefillShape, ...],
    kinds: Mapping[str, str],
    problems: list[str],
) -> str | None:
    if raw is None:
        return None
    before = len(problems)
    if not isinstance(raw, str) or kinds.get(raw) != "number":
        problems.append(
            f"{where} prefill selectionLimit {raw!r} is not one of its own number field keys"
        )
    if not _LIMITED & set(shapes):
        problems.append(f"{where} prefill selectionLimit needs the label_list or label_paths shape")
    return str(raw) if len(problems) == before else None


def read_entity_source(where: str, raw: object, problems: list[str]) -> EntitySourceEntry | None:
    """Read an ``entitySource``; ``None`` when it is absent or not an object (a problem)."""
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        problems.append(f"{where} entitySource is not an object")
        return None
    _keys(f"{where} entitySource", raw, {"key", "outputType"}, problems)
    key, output_type = raw.get("key"), raw.get("outputType")
    if not is_key(key):
        problems.append(f"{where} entitySource key {key!r} is not lower-case letters and '_'")
    if not isinstance(output_type, str):
        problems.append(f"{where} entitySource outputType is not a string")
    return EntitySourceEntry(key=str(key), output_type=str(output_type))


def check_answer_rules(
    entries: Mapping[str, OutputSettingsEntry], catalog: OutputTypeCatalog, problems: list[str]
) -> None:
    """Check every answer rule whose value is a settings field against the declared fields.

    The field must be one of the output type's own, not a shared one, and of a kind
    ``SETTINGS_RULES`` allows. An output type the catalog does not list is reported elsewhere.
    """
    for key, entry in entries.items():
        if not catalog.is_known(key):
            continue
        kinds: dict[str, str] = {field.key: field.kind for field in entry.fields}
        answer = catalog.answer_format(key)
        for rule, allowed in SETTINGS_RULES.items():
            named = getattr(answer, rule)
            if named is not None and kinds.get(named) not in allowed:
                problems.append(
                    f"output type {key!r} answer rule {rule} {named!r} is not one of its own "
                    f"{' or '.join(allowed)} field keys"
                )


def check_entity_sources(
    entries: Mapping[str, OutputSettingsEntry],
    common: tuple[FieldEntry, ...],
    known: set[str],
    problems: list[str],
) -> None:
    """Check every entity source against the other declarations.

    The source must be another output type of the catalog that takes ``spans``; the
    declaring type must take ``triples`` (its own entities come from them when it is used
    alone); the recording key must not be any key its fragment already has a use for.
    """
    shared = {key for field in common for key in field.settings_keys()}
    for entry in entries.values():
        source = entry.entity_source
        if source is None:
            continue
        where = f"output type {entry.key!r} entitySource"
        if source.output_type == entry.key:
            problems.append(f"{where} outputType {source.output_type!r} is itself")
        elif source.output_type not in known:
            problems.append(f"{where} outputType {source.output_type!r} is not in the catalog")
        else:
            other = entries.get(source.output_type)
            if other is not None and (other.prefill is None or "spans" not in other.prefill.shapes):
                problems.append(f"{where} source {other.key!r} does not declare the spans shape")
        if entry.prefill is None or "triples" not in entry.prefill.shapes:
            problems.append(f"{where} needs its prefill, which does not declare the triples shape")
        own = {key for field in entry.fields for key in field.settings_keys()}
        taken = own | shared | {item.key for item in entry.rejected_keys} | set(entry.retired_keys)
        if source.key in taken:
            problems.append(f"{where} key {source.key!r} is a field, rejected or retired key")


def check_template(
    entry: OutputSettingsEntry, common: tuple[FieldEntry, ...], problems: list[str]
) -> None:
    """Check an output type's template in every supported language."""
    if entry.template is None:
        return
    for locale in SUPPORTED_LOCALES:
        settings = entry.template.settings_for(locale)
        for problem in validate_output_settings(entry, common, settings):
            problems.append(
                f"{entry.key} template ({locale}) has {problem.code} at {list(problem.path)}"
            )
