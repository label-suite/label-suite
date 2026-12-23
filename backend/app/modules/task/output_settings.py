"""The settings declaration of every output type (task-new-output-settings design D1).

``output_settings.json`` declares, for each output type of the catalog, the panel fields
(kind, required, names, check parameters and default), the preview kind and flags, and the
keys a settings fragment must not carry; the shared ``allow_bypass`` is declared once in
``commonFields``. Output types refer to the catalog by key only. The file is read and
checked when this module is imported, and every default must pass
``validate_output_settings`` in every language, so a broken declaration stops the service
from starting (Hard Rule 5). The checks live in ``output_settings_rules``.
"""

import copy
import json
from collections import Counter
from collections.abc import Mapping
from pathlib import Path
from typing import Any, get_args

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.output_settings_parts import (
    check_answer_rules,
    check_entity_sources,
    check_template,
    default_settings,
    read_always_on,
    read_entity_source,
    read_prefill,
    read_template,
)
from app.modules.task.output_settings_rules import (
    DIMENSION_PARTS,
    FieldEntry,
    OutputSettingsEntry,
    ProblemCode,
    RejectedKeyEntry,
    SettingsProblem,
    is_key,
    is_number,
    is_positive,
    validate_output_settings,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.schemas import FieldKind, PreviewKind

__all__ = [
    "OUTPUT_SETTINGS_CATALOG",
    "OUTPUT_SETTINGS_FILE",
    "FieldEntry",
    "FieldKind",
    "OutputSettingsCatalog",
    "OutputSettingsEntry",
    "OutputSettingsError",
    "PreviewKind",
    "ProblemCode",
    "RejectedKeyEntry",
    "SettingsProblem",
    "default_settings",
    "validate_output_settings",
]

OUTPUT_SETTINGS_FILE = Path(__file__).resolve().parent / "output_settings.json"
"""The settings declaration file shipped with the task module."""

_KINDS: tuple[str, ...] = get_args(FieldKind)
_PREVIEWS: tuple[str, ...] = get_args(PreviewKind)
_FIELD_ATTRIBUTES = frozenset({"key", "kind", "required", "label", "hint", "default"})
_PARAMETERS: Mapping[str, tuple[str, ...]] = {
    "label_list": ("addLabel",),
    "label_tree": ("addLabel", "maxDepth", "maxNodes", "maxTextLength"),
    "tag_list": ("placeholder",),
    "choice": ("options",),
    "boolean": (),
    "number": ("minimum", "integer"),
    "text": ("maxLength",),
    "dimension": ("dimensionKeys",),
    "dimension_list": ("minItems",),
}
_TEXTS = {"addLabel": False, "placeholder": True}
"""The localized parameters, each with whether it may be null."""
_TREE_LIMITS = {
    "maxDepth": "max_depth",
    "maxNodes": "max_nodes",
    "maxTextLength": "max_text_length",
}
"""A ``label_tree``'s limits and the ``FieldEntry`` attribute each one becomes."""


def _dimension_keys(value: object) -> bool:
    return (
        isinstance(value, Mapping)
        and set(value) == set(DIMENSION_PARTS)
        and all(is_key(value[part]) for part in DIMENSION_PARTS)
    )


_CHECKS: Mapping[str, tuple[Any, str]] = {
    "minimum": (lambda v: v is None or is_number(v), "is not a number or null"),
    "integer": (lambda v: isinstance(v, bool), "is not a boolean"),
    "maxLength": (lambda v: v is None or is_positive(v), "is not a positive integer or null"),
    "minItems": (is_positive, "is not a positive integer"),
    "maxDepth": (is_positive, "is not a positive integer"),
    "maxNodes": (is_positive, "is not a positive integer"),
    "maxTextLength": (is_positive, "is not a positive integer"),
    "dimensionKeys": (_dimension_keys, "is not the keys of name, min, max and step"),
}
"""The non-localized check parameters: a predicate on the value and what is wrong."""


class OutputSettingsError(Exception):
    """The settings declaration breaks a rule; the message names every problem found."""


class _Reader:
    """Turns raw declarations into entries, collecting every problem it finds."""

    def __init__(self) -> None:
        self.problems: list[str] = []

    def items(self, where: str, value: object, *, empty: bool = False) -> list[Any]:
        if not isinstance(value, list) or (not value and not empty):
            self.problems.append(f"{where} is not a {'' if empty else 'non-empty '}list")
            return []
        return value

    def key(self, where: str, value: object) -> str:
        if not is_key(value):
            self.problems.append(f"{where} key {value!r} is not lower-case letters and '_'")
        return str(value)

    def flag(self, where: str, raw: Mapping[str, Any], name: str) -> bool:
        if not isinstance(raw.get(name), bool):
            self.problems.append(f"{where} {name} is not a boolean")
        return raw.get(name) is True

    def texts(self, where: str, value: object, name: str) -> Mapping[str, str]:
        texts = value if isinstance(value, Mapping) else {}
        for locale in SUPPORTED_LOCALES:
            text = texts.get(locale)
            if not isinstance(text, str) or not text:
                self.problems.append(f"{where} has no {locale} {name}")
        return {locale: str(texts.get(locale, "")) for locale in SUPPORTED_LOCALES}

    def optional_texts(self, where: str, value: object, name: str) -> Mapping[str, str] | None:
        return None if value is None else self.texts(where, value, name)

    def options(self, where: str, value: object) -> dict[str, Mapping[str, str]]:
        items = value if isinstance(value, list) else []
        options: dict[str, Mapping[str, str]] = {}
        for index, item in enumerate(items):
            option = item if isinstance(item, Mapping) else {}
            name = f"{where} options[{index}]"
            options[self.key(name, option.get("value"))] = self.texts(
                name, option.get("label"), "label"
            )
        if len(options) < 2 or len(options) != len(items):
            self.problems.append(f"{where} options is not a list of at least two distinct options")
        return options

    def parameters(self, where: str, raw: Mapping[str, Any], kind: str) -> dict[str, Any] | None:
        allowed = _PARAMETERS[kind]
        before = len(self.problems)
        for name in sorted(set(raw) - _FIELD_ATTRIBUTES - set(allowed)):
            self.problems.append(f"{where} {name} is not allowed for {kind}")
        values: dict[str, Any] = {}
        for name in allowed:
            if name in _TEXTS:
                read = self.optional_texts if _TEXTS[name] else self.texts
                values[name] = read(where, raw.get(name), name)
            elif name == "options":
                values[name] = self.options(where, raw.get(name))
            else:
                check, wrong = _CHECKS[name]
                if not check(raw.get(name)):
                    self.problems.append(f"{where} {name} {wrong}")
                values[name] = copy.deepcopy(raw.get(name))
        return values if len(self.problems) == before else None

    def default(self, where: str, kind: str, value: object) -> object:
        if kind == "text" and not (
            isinstance(value, Mapping)
            and all(isinstance(value.get(locale), str) for locale in SUPPORTED_LOCALES)
        ):
            self.problems.append(f"{where} default is not text in every language")
        if kind == "dimension" and not (
            isinstance(value, Mapping) and set(value) == set(DIMENSION_PARTS)
        ):
            self.problems.append(f"{where} default is not a dimension")
        return copy.deepcopy(value)

    def field(self, where: str, raw: object) -> FieldEntry | None:
        if not isinstance(raw, Mapping):
            self.problems.append(f"{where} is not an object")
            return None
        before = len(self.problems)
        key = self.key(where, raw.get("key"))
        required = self.flag(where, raw, "required")
        labels = self.texts(where, raw.get("label"), "label")
        hints = self.optional_texts(where, raw.get("hint"), "hint")
        kind = raw.get("kind")
        if kind not in _KINDS:
            self.problems.append(f"{where} kind {kind!r} is not in the closed set")
            return None
        params = self.parameters(where, raw, str(kind))
        default = self.default(where, str(kind), raw.get("default"))
        if params is None or len(self.problems) > before:
            return None
        options = params.pop("options", {})
        limits = {a: params.pop(n) for n, a in _TREE_LIMITS.items() if n in params}
        return FieldEntry(
            key=key,
            kind=kind,
            required=required,
            labels=labels,
            hints=hints,
            texts={name: params.pop(name) for name in _TEXTS if name in params},
            constraints=params,
            options=options,
            default=default,
            **limits,
        )

    def fields(self, where: str, raw: list[Any]) -> tuple[FieldEntry, ...] | None:
        fields = [self.field(f"{where}[{index}]", item) for index, item in enumerate(raw)]
        complete = [field for field in fields if field is not None]
        return tuple(complete) if len(complete) == len(fields) else None

    def rejected(self, where: str, raw: object) -> RejectedKeyEntry:
        item = raw if isinstance(raw, Mapping) else {}
        return RejectedKeyEntry(
            key=self.key(where, item.get("key")),
            messages=self.texts(where, item.get("message"), "message"),
        )

    def entry(
        self, where: str, raw: object, common: tuple[FieldEntry, ...]
    ) -> OutputSettingsEntry | None:
        if not isinstance(raw, Mapping):
            self.problems.append(f"{where} is not an object")
            return None
        key = self.key(where, raw.get("key"))
        where = f"{where} ({key})"
        preview = raw.get("preview")
        if preview not in _PREVIEWS:
            self.problems.append(f"{where} preview {preview!r} is not in the closed set")
        order = raw.get("previewOrder")
        if not isinstance(order, int) or isinstance(order, bool):
            self.problems.append(f"{where} previewOrder is not an integer")
        flags = [
            self.flag(where, raw, n)
            for n in ("rendersInput", "rendersEvidence", "showsPreviewTitle")
        ]
        rejected = tuple(
            self.rejected(f"{where} rejectedKeys[{i}]", item)
            for i, item in enumerate(
                self.items(f"{where} rejectedKeys", raw.get("rejectedKeys"), empty=True)
            )
        )
        retired = tuple(
            self.key(f"{where} retiredKeys[{i}]", item)
            for i, item in enumerate(
                self.items(f"{where} retiredKeys", raw.get("retiredKeys"), empty=True)
            )
        )
        fields = self.fields(
            f"{where} fields", self.items(f"{where} fields", raw.get("fields"), empty=True)
        )
        if fields is None or preview not in _PREVIEWS or not isinstance(order, int):
            return None
        template = read_template(where, raw.get("template"), (*fields, *common), self.problems)
        return OutputSettingsEntry(
            key=key,
            preview=preview,
            renders_input=flags[0],
            renders_evidence=flags[1],
            shows_preview_title=flags[2],
            preview_order=order,
            fields=fields,
            rejected_keys=rejected,
            retired_keys=retired,
            always_on_keys=read_always_on(
                where, raw.get("alwaysOnKeys"), (*fields, *common), template, self.problems
            ),
            template=template,
            prefill=read_prefill(where, raw.get("prefill"), fields, self.problems),
            entity_source=read_entity_source(where, raw.get("entitySource"), self.problems),
        )

    def collisions(self, entry: OutputSettingsEntry, common: tuple[FieldEntry, ...]) -> None:
        where = f"output type {entry.key!r}"
        own = [key for field in entry.fields for key in field.settings_keys()]
        shared = {key for field in common for key in field.settings_keys()}
        rejected = [item.key for item in entry.rejected_keys]
        groups = (
            ("a shared field key", shared),
            ("a rejected key", rejected),
            ("a retired key", entry.retired_keys),
        )
        for key, count in Counter(own).items():
            if count > 1:
                self.problems.append(f"{where} field key {key!r} repeats")
            for name, keys in groups:
                if key in keys:
                    self.problems.append(f"{where} field key {key!r} is {name}")
        for key, count in Counter([*rejected, *entry.retired_keys]).items():
            if count > 1:
                self.problems.append(
                    f"{where} key {key!r} repeats in its rejected and retired keys"
                )

    def coverage(self, raw: list[Any], catalog: OutputTypeCatalog) -> None:
        keys = [item.get("key") for item in raw if isinstance(item, Mapping)]
        for key in keys:
            if isinstance(key, str) and not catalog.is_known(key):
                self.problems.append(f"output type {key!r} is not in the catalog")
        for key, count in Counter(map(str, keys)).items():
            if count > 1:
                self.problems.append(f"output type {key!r} has more than one declaration")
        for key in catalog.keys():
            if key not in keys:
                self.problems.append(f"output type {key!r} has no declaration")
        orders = Counter(
            item.get("previewOrder")
            for item in raw
            if isinstance(item, Mapping) and isinstance(item.get("previewOrder"), int)
        )
        self.problems.extend(
            f"previewOrder {order} repeats" for order, n in orders.items() if n > 1
        )

    def defaults(self, entry: OutputSettingsEntry, common: tuple[FieldEntry, ...]) -> None:
        for locale in SUPPORTED_LOCALES:
            settings = default_settings(entry, common, locale)
            for problem in validate_output_settings(entry, common, settings):
                self.problems.append(
                    f"{entry.key} default ({locale}) has {problem.code} at {list(problem.path)}"
                )


class OutputSettingsCatalog:
    """Every output type's settings declaration and the shared fields; immutable.

    Build one with ``load`` (a file) or ``from_data`` (parsed data, for tests).
    """

    def __init__(
        self, entries: Mapping[str, OutputSettingsEntry], common: tuple[FieldEntry, ...]
    ) -> None:
        self._entries = dict(entries)
        self._common = common

    @classmethod
    def from_data(cls, data: Any, catalog: OutputTypeCatalog) -> "OutputSettingsCatalog":
        """Build the declarations from data shaped like ``output_settings.json``.

        Args:
            data: The parsed JSON value.
            catalog: The output-type catalog the declarations refer to.

        Returns:
            The validated declarations.

        Raises:
            OutputSettingsError: A list is missing or empty; a key is not lower-case
                letters and underscores; a catalog key has no declaration, or one is
                declared twice or is not in the catalog; a kind or preview is outside its
                closed set; a field carries a parameter of another kind or a parameter
                of the wrong type; a field key repeats or is a shared, rejected or retired
                key; a text misses a supported language; two preview orders tie; a
                default or template fails ``validate_output_settings`` in some language;
                or ``alwaysOnKeys``, ``prefill``, ``entitySource`` or an answer rule breaks
                a rule of ``output_settings_parts``. The message names every problem found.
        """
        if not isinstance(data, Mapping):
            raise OutputSettingsError("the output settings are not an object")
        reader = _Reader()
        common = reader.fields(
            "commonFields", reader.items("commonFields", data.get("commonFields"))
        )
        raw = reader.items("outputTypes", data.get("outputTypes"))
        shared = common or ()
        entries = [
            reader.entry(f"outputTypes[{index}]", item, shared) for index, item in enumerate(raw)
        ]
        reader.coverage(raw, catalog)
        built = {entry.key: entry for entry in entries if entry is not None}
        for entry in built.values():
            before = len(reader.problems)
            reader.collisions(entry, shared)
            if len(reader.problems) == before and common is not None:
                reader.defaults(entry, common)
                check_template(entry, common, reader.problems)
        check_entity_sources(built, shared, set(catalog.keys()), reader.problems)
        check_answer_rules(built, catalog, reader.problems)
        if reader.problems or common is None:
            raise OutputSettingsError("; ".join(reader.problems))
        return cls(built, common)

    @classmethod
    def load(cls, path: Path, catalog: OutputTypeCatalog) -> "OutputSettingsCatalog":
        """Read and validate a settings declaration file.

        Args:
            path: The JSON file.
            catalog: The output-type catalog the declarations refer to.

        Returns:
            The validated declarations.

        Raises:
            OSError: The file cannot be read.
            json.JSONDecodeError: The file is not JSON.
            OutputSettingsError: The content breaks a rule (see ``from_data``).
        """
        return cls.from_data(json.loads(path.read_text(encoding="utf-8")), catalog)

    def declaration(self, key: str) -> OutputSettingsEntry:
        """Return the declaration of output type ``key``.

        Raises:
            KeyError: ``key`` has no declaration.
        """
        return self._entries[key]

    def common_fields(self) -> tuple[FieldEntry, ...]:
        """Return the shared fields every output type ends with, in order."""
        return self._common

    def keep_always_on(self, output_configs: Mapping[str, Any]) -> dict[str, Any]:
        """Return the fragments with every switch that cannot be turned off turned on.

        Whoever reads a stored ``output_configs`` for such a switch comes through here,
        because an old version may still hold it as off.

        Args:
            output_configs: Settings fragments by output type; not changed.

        Returns:
            The same output types in the same order. A fragment is a new one when its output
            type declares such a switch; any other, and that of an output type without a
            declaration, is the one given.
        """
        return {
            key: {**config, **dict.fromkeys(entry.always_on_keys, True)}
            if (entry := self._entries.get(key)) is not None and entry.always_on_keys
            else config
            for key, config in output_configs.items()
        }


OUTPUT_SETTINGS_CATALOG = OutputSettingsCatalog.load(OUTPUT_SETTINGS_FILE, OUTPUT_TYPE_CATALOG)
"""The shipped declarations, loaded and checked against the catalog on import."""
