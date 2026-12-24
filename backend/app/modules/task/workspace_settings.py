"""What the annotation workspace needs of the frozen settings, or that they are incomplete.

A pure function (spec 04-02 §進不來的時候 第 5 條; change annotation-answering A5, A6). It gives
out what the declaration of an output type lists and nothing else, so a key the platform does not
know, does not accept or has retired stays inside, and so does where entities come from. No
output type is told by its name (Hard Rule 5).

One output type that cannot be shown leaves none of them: with only the good ones an annotator
would submit a half answer. ``validate_task_config`` is not asked, because its rules get
stricter and a task that was published once has to stay open.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_settings_rules import (
    DIMENSION_PARTS,
    FieldEntry,
    OutputSettingsEntry,
    is_number,
)
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.task_settings_rules import StoredSettings

__all__ = [
    "SettingsGap",
    "SettingsGapReason",
    "WorkspaceCatalog",
    "WorkspaceOutput",
    "WorkspaceOutputs",
    "workspace_outputs",
]

BYPASS_KEY = "allow_bypass"
"""The shared settings field that says whether an annotator may answer "unable to determine"."""

SettingsGapReason = Literal[
    "no_outputs", "unknown_output_type", "missing_setting", "empty_labels", "invalid_dimension"
]


@dataclass(frozen=True)
class WorkspaceCatalog:
    """The platform's output types and what each one declares; loading them checks that all do."""

    types: OutputTypeCatalog
    settings: OutputSettingsCatalog

    def declarations(self) -> dict[str, OutputSettingsEntry]:
        """Return what every output type declares, by its key."""
        return {key: self.settings.declaration(key) for key in self.types.keys()}

    def unplaced_spans(self) -> frozenset[str]:
        """Return the output types whose answers mark the text but may leave a place out."""
        formats = {key: self.types.answer_format(key) for key in self.types.keys()}
        return frozenset(
            key
            for key, each in formats.items()
            if each.presentation == "spans" and not each.positions_required
        )


@dataclass(frozen=True)
class SettingsGap:
    """Why the settings cannot be used; for the platform's log and nobody else.

    Attributes:
        output_type: The key of the output type, or ``None`` when there is none at all.
        reason: The first check that failed.
    """

    output_type: str | None
    reason: SettingsGapReason


@dataclass(frozen=True)
class WorkspaceOutput:
    """One output type of a task as an annotator answers it.

    Attributes:
        entry: Its declaration.
        settings: The stored values of its own declared fields; an optional one may be missing.
        allows_bypass: Whether it can be answered with "unable to determine".
    """

    entry: OutputSettingsEntry = field(repr=False)
    settings: Mapping[str, Any] = field(repr=False)
    allows_bypass: bool


@dataclass(frozen=True)
class WorkspaceOutputs:
    """Every output type in the stored order, or none and the first gap."""

    outputs: tuple[WorkspaceOutput, ...]
    problem: SettingsGap | None


def _is_name(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_list(value: object) -> bool:
    return isinstance(value, list)


def _is_text(value: object) -> bool:
    return isinstance(value, str)


def _is_flag(value: object) -> bool:
    return isinstance(value, bool)


_IS_THERE: Mapping[str, Callable[[object], bool]] = {
    "label_list": _is_list,
    "label_tree": _is_list,
    "tag_list": _is_list,
    "choice": _is_text,
    "boolean": _is_flag,
    "number": is_number,
    "text": _is_text,
    "dimension_list": _is_list,
}
"""Whether a value is one of its kind at all; the finer rules are those of a save."""


def _has_a_name(labels: object) -> bool:
    return isinstance(labels, list) and any(
        isinstance(label, Mapping) and _is_name(label.get("name")) for label in labels
    )


def _can_be_scored(dimension: object, keys: Mapping[str, str]) -> bool:
    if not isinstance(dimension, Mapping):
        return False
    name, low, high, step = (dimension.get(keys[part]) for part in DIMENSION_PARTS)
    return (
        _is_name(name)
        and is_number(low)
        and is_number(high)
        and is_number(step)
        and low < high
        and step > 0
    )


def _gap(entry: FieldEntry, settings: Mapping[str, Any]) -> SettingsGapReason | None:
    """Return what is wrong with a required field, or ``None``."""
    if entry.kind == "dimension":
        keys = entry.constraints["dimensionKeys"]
        if any(settings.get(keys[part]) is None for part in DIMENSION_PARTS):
            return "missing_setting"
        return None if _can_be_scored(settings, keys) else "invalid_dimension"
    value = settings.get(entry.key)
    if not _IS_THERE[entry.kind](value):
        return "missing_setting"
    if entry.kind in ("label_list", "label_tree") and not _has_a_name(value):
        return "empty_labels"
    if entry.kind == "dimension_list":
        parts = {part: part for part in DIMENSION_PARTS}
        if not value or not all(_can_be_scored(each, parts) for each in value):
            return "invalid_dimension"
    return None


def _bypass_default(catalog: OutputSettingsCatalog) -> bool:
    return any(each.key == BYPASS_KEY and each.default is True for each in catalog.common_fields())


def workspace_outputs(config: StoredSettings, catalog: WorkspaceCatalog) -> WorkspaceOutputs:
    """Return what the workspace shows of the output types.

    Args:
        config: The settings frozen for the cycle.
        catalog: The platform's output types and declarations.

    Returns:
        Every output type in the stored order, or none of them with the first gap. The settings
        are the stored ones and are not to be changed.
    """
    keys = [str(key) for key in config.payload["outputs"]]
    if not keys:
        return WorkspaceOutputs((), SettingsGap(None, "no_outputs"))
    stored = config.payload.get("output_configs") or {}
    outputs: list[WorkspaceOutput] = []
    for key in keys:
        if not catalog.types.is_known(key):
            return WorkspaceOutputs((), SettingsGap(key, "unknown_output_type"))
        fragment = stored.get(key)
        if not isinstance(fragment, Mapping):
            return WorkspaceOutputs((), SettingsGap(key, "missing_setting"))
        entry = catalog.settings.declaration(key)
        for each in entry.fields:
            if each.required and (reason := _gap(each, fragment)) is not None:
                return WorkspaceOutputs((), SettingsGap(key, reason))
        # The switch is always read through here: an old version may still hold it as off.
        kept = catalog.settings.keep_always_on({key: fragment})[key]
        names = [name for each in entry.fields for name in each.settings_keys()]
        outputs.append(
            WorkspaceOutput(
                entry,
                {name: fragment[name] for name in names if name in fragment},
                bool(kept.get(BYPASS_KEY, _bypass_default(catalog.settings))),
            )
        )
    return WorkspaceOutputs(tuple(outputs), None)
