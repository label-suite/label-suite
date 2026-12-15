"""The check of a whole task configuration (task-new-preview-advanced design D5).

A whole configuration is ``{"input_type", "item_names"?, "outputs": [{"type", "config"}]}``,
the content of step two's settings editor and what creating a task sends (#762 calls
``validate_task_config`` there; nothing calls it in this module's own routes). It wraps
``validate_output_settings`` for each ``config``, prefixing its paths with
``("outputs", i, "config")``, and adds the rules that span the whole document: the first
step's selection, item names and the entity-source record. The rules depend on the
declarations only, never on an output type's name (Hard Rule 5). The frontend checker
implements the same rules, held to the same answers by
``tests/unit/task/task_config_cases.json``.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Literal

from app.modules.task.creation_options import ITEM_NAME_MAX_LENGTH, TaskCreationOptions
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_settings_rules import (
    FieldEntry,
    OutputSettingsEntry,
    ProblemCode,
    validate_output_settings,
)
from app.modules.task.output_types import OutputTypeCatalog

__all__ = [
    "ConfigProblem",
    "ConfigProblemCode",
    "TaskConfigCatalog",
    "TaskSelection",
    "validate_task_config",
]

ConfigProblemCode = Literal[
    "wrong_type",
    "required",
    "unknown_key",
    "unknown_output_type",
    "duplicate_output",
    "selection_mismatch",
    "item_names_invalid",
    "source_mismatch",
]
"""The problem codes of the whole configuration; a fragment keeps its own codes."""

_Path = tuple[str | int, ...]
_Found = list[tuple[_Path, ConfigProblemCode]]
_ROOT_KEYS = ("input_type", "item_names", "outputs")
_OUTPUT_KEYS = ("type", "config")


@dataclass(frozen=True)
class ConfigProblem:
    """One problem of a whole configuration.

    Attributes:
        path: Where the problem is, from the root, e.g.
            ``("outputs", 1, "config", "label_options", 0, "id")``; empty for the root.
        code: A ``ConfigProblemCode``, or the fragment problem's own code.
        output_type: The output type whose fragment holds the problem, else ``None``.
    """

    path: _Path
    code: ConfigProblemCode | ProblemCode
    output_type: str | None


@dataclass(frozen=True)
class TaskSelection:
    """The first step's choice the configuration must mirror.

    Attributes:
        input_type: The chosen input type's key.
        output_types: The chosen output types' keys; their order is not checked.
    """

    input_type: str
    output_types: tuple[str, ...]


@dataclass(frozen=True)
class TaskConfigCatalog:
    """What a whole configuration is checked against; immutable.

    Attributes:
        declarations: Every output type's settings declaration, by key.
        common: The shared fields every fragment ends with.
        item_name_counts: For each input type with item names, how many it takes.
    """

    declarations: Mapping[str, OutputSettingsEntry]
    common: tuple[FieldEntry, ...]
    item_name_counts: Mapping[str, int]

    @classmethod
    def from_configuration(
        cls,
        options: TaskCreationOptions,
        settings: OutputSettingsCatalog,
        catalog: OutputTypeCatalog,
    ) -> "TaskConfigCatalog":
        """Build the catalog from the loaded configuration.

        Raises:
            KeyError: A catalog key has no settings declaration; the loaders rule it out.
        """
        return cls(
            declarations={key: settings.declaration(key) for key in catalog.keys()},
            common=settings.common_fields(),
            item_name_counts={
                entry.key: len(entry.item_name_fallbacks)
                for entry in options.input_types()
                if entry.item_name_fallbacks is not None
            },
        )


def _types(outputs: list[Any], known: set[str]) -> set[str]:
    types = (item.get("type") for item in outputs if isinstance(item, Mapping))
    return {key for key in types if isinstance(key, str) and key in known}


def _root(document: Mapping[str, Any], selection: TaskSelection, known: set[str]) -> _Found:
    found: _Found = []
    if "input_type" not in document:
        found.append((("input_type",), "required"))
    elif document["input_type"] != selection.input_type:
        found.append((("input_type",), "selection_mismatch"))
    outputs = document.get("outputs")
    if "outputs" not in document:
        found.append((("outputs",), "required"))
    elif not isinstance(outputs, list):
        found.append((("outputs",), "wrong_type"))
    elif _types(outputs, known) != set(selection.output_types):
        found.append((("outputs",), "selection_mismatch"))
    found.extend(((key,), "unknown_key") for key in document if key not in _ROOT_KEYS)
    return found


def _item_names(document: Mapping[str, Any], count: int | None) -> _Found:
    if count is None:
        return [(("item_names",), "item_names_invalid")] if "item_names" in document else []
    names = document.get("item_names")
    if not isinstance(names, list) or len(names) != count:
        return [(("item_names",), "item_names_invalid")]
    return [
        (("item_names", index), "item_names_invalid")
        for index, name in enumerate(names)
        if not isinstance(name, str) or len(name) > ITEM_NAME_MAX_LENGTH
    ]


def _source(
    entry: OutputSettingsEntry, path: _Path, config: object, chosen: set[str]
) -> list[ConfigProblem]:
    source = entry.entity_source
    if source is None or not isinstance(config, Mapping):
        return []
    if (source.output_type in chosen) == (source.key in config):
        return []
    return [ConfigProblem((*path, source.key), "source_mismatch", entry.key)]


def _output(
    index: int, item: object, seen: set[str], chosen: set[str], catalog: TaskConfigCatalog
) -> list[ConfigProblem]:
    path: _Path = ("outputs", index)
    if not isinstance(item, Mapping):
        return [ConfigProblem(path, "wrong_type", None)]
    found = [
        ConfigProblem((*path, key), "required", None) for key in _OUTPUT_KEYS if key not in item
    ]
    found.extend(
        ConfigProblem((*path, k), "unknown_key", None) for k in item if k not in _OUTPUT_KEYS
    )
    key = item.get("type")
    entry = catalog.declarations.get(key) if isinstance(key, str) else None
    if "type" in item and entry is None:
        found.append(ConfigProblem((*path, "type"), "unknown_output_type", None))
    if entry is None:
        return found
    if entry.key in seen:
        found.append(ConfigProblem((*path, "type"), "duplicate_output", None))
    seen.add(entry.key)
    if "config" not in item:
        return found
    config_path: _Path = (*path, "config")
    found.extend(_source(entry, config_path, item["config"], chosen))
    for problem in validate_output_settings(entry, catalog.common, item["config"]):
        found.append(ConfigProblem((*config_path, *problem.path), problem.code, entry.key))
    return found


def validate_task_config(
    document: object, selection: TaskSelection, catalog: TaskConfigCatalog
) -> list[ConfigProblem]:
    """Check a whole task configuration against the first step and the declarations.

    A pure function: it does not change ``document`` and raises nothing.

    Args:
        document: The whole configuration, normally a JSON object.
        selection: The first step's input type and output types; the document mirrors
            them and cannot change them.
        catalog: The declarations and item-name counts to check against.

    Returns:
        Every problem: the root's (``input_type``, ``outputs``, unknown keys), then
        ``item_names``, then each output in order with its own problems first, its type,
        its entity-source record, and its fragment's problems under
        ``("outputs", i, "config")``. Empty when there is none.
    """
    if not isinstance(document, Mapping):
        return [ConfigProblem((), "wrong_type", None)]
    known = set(catalog.declarations)
    found = [
        ConfigProblem(path, code, None)
        for path, code in (
            *_root(document, selection, known),
            *_item_names(document, catalog.item_name_counts.get(selection.input_type)),
        )
    ]
    outputs = document.get("outputs")
    if not isinstance(outputs, list):
        return found
    chosen = _types(outputs, known)
    seen: set[str] = set()
    for index, item in enumerate(outputs):
        found.extend(_output(index, item, seen, chosen, catalog))
    return found
