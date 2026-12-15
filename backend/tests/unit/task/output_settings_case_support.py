"""Turn a declaration fragment of the shared case list into the validator's input (D1).

``output_settings_cases.json`` is shared with the frontend checker, so each case carries
only what the rules read: ``key``, ``kind``, ``required`` and the check parameters named as
in api-contract §TaskSettingField (``maxLength``, ``minimum``, ``integer``, ``minItems``,
``dimensionKeys``, a ``label_tree``'s ``maxDepth``, ``maxNodes`` and ``maxTextLength``; a
``choice``'s ``options`` as plain values). The shared ``allow_bypass``
comes last in ``fields``, as the response lists it. Everything filled in here (names,
preview kind and flags, defaults) is never read by ``validate_output_settings``.
"""

from collections.abc import Mapping
from typing import Any

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.output_settings import FieldEntry, OutputSettingsEntry, RejectedKeyEntry
from app.modules.task.output_settings_parts import EntitySourceEntry

CASES_FILE_NAME = "output_settings_cases.json"
"""The shared case list, next to this file."""

_CONSTRAINTS = ("maxLength", "minimum", "integer", "minItems", "dimensionKeys")


def _names(text: str) -> Mapping[str, str]:
    return {locale: text for locale in SUPPORTED_LOCALES}


def _field(raw: Mapping[str, Any]) -> FieldEntry:
    return FieldEntry(
        key=raw["key"],
        kind=raw["kind"],
        required=raw["required"],
        labels=_names(raw["key"]),
        constraints={name: raw[name] for name in _CONSTRAINTS if name in raw},
        options={value: _names(value) for value in raw.get("options", ())},
        max_depth=raw.get("maxDepth"),
        max_nodes=raw.get("maxNodes"),
        max_text_length=raw.get("maxTextLength"),
    )


def _entity_source(raw: Mapping[str, Any] | None) -> EntitySourceEntry | None:
    if raw is None:
        return None
    return EntitySourceEntry(key=raw["key"], output_type=raw["outputType"])


def entry_from_case(
    output_type: str, declaration: Mapping[str, Any]
) -> tuple[OutputSettingsEntry, tuple[FieldEntry, ...]]:
    """Return the declaration of one case and its shared fields.

    The last field (``allow_bypass``) becomes the shared field; the others are the output
    type's own fields. Names are the key in every language; the preview kind and flags are
    fixed values. An ``entitySource`` (``key`` and ``outputType``) is carried over.
    """
    fields = tuple(_field(raw) for raw in declaration["fields"])
    entry = OutputSettingsEntry(
        key=output_type,
        preview="slider",
        renders_input=False,
        renders_evidence=False,
        shows_preview_title=True,
        preview_order=1,
        fields=fields[:-1],
        rejected_keys=tuple(
            RejectedKeyEntry(key=key, messages=_names(key)) for key in declaration["rejectedKeys"]
        ),
        retired_keys=tuple(declaration["retiredKeys"]),
        entity_source=_entity_source(declaration.get("entitySource")),
    )
    return entry, fields[-1:]
