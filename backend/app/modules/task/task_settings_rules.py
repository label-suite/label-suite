"""The rules of the task settings' basic info and label settings (design D4–D6).

They follow system-design §基本資料的內容與檢查 and §標記設定的內容與檢查. What a basic-info save
resets is planned in ``task_settings_resets.py``.

Pure functions over the stored settings, the request and the shipped configuration; none
reads a database or changes its input.

- ``revision_of`` and ``updated_at_of`` turn the task's ``updated_at`` into the opaque
  ``revision`` and back; anything else is ``None``, which the service treats as stale.
- ``check_basic_info`` runs task creation's name, first-step and column checks with the
  columns limited to the public ones of the task's files; ``check_label_config`` checks a
  whole configuration against the stored choice, and ``check_config_file_name`` the
  configuration file name.
- ``compose_config`` builds the whole configuration a basic-info save stores; it reads the
  declarations only, never an output type's or a category's key (Hard Rule 5).

Every problem is a path from the body root and a rule code, never a submitted value, a
column or a file name.
"""

import copy
import re
import unicodedata
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from app.modules.task.output_settings import default_settings
from app.modules.task.schemas import FieldRole, TaskThreadFields
from app.modules.task.task_config_rules import (
    TaskConfigCatalog,
    TaskSelection,
    validate_task_config,
)
from app.modules.task.task_create_rules import (
    CreateProblem,
    Path,
    TaskCreateRules,
    check_columns,
    check_first_step,
    check_task_name,
)

__all__ = [
    "CONFIG_FILE_NAME_MAX_LENGTH",
    "SettingsSelection",
    "StoredSettings",
    "check_basic_info",
    "check_composed_config",
    "check_config",
    "check_config_file_name",
    "check_label_config",
    "compose_config",
    "config_file_name_of",
    "input_columns_changed",
    "order_outputs",
    "revision_of",
    "updated_at_of",
]

CONFIG_FILE_NAME_MAX_LENGTH = 255
"""The most code points of a stored configuration file name."""

_REVISION = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z", re.ASCII)
_REVISION_FORMAT = "%Y-%m-%dT%H:%M:%S.%fZ"


@dataclass(frozen=True)
class SettingsSelection:
    """The three choices of a basic-info request.

    Attributes:
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
    """

    categories: tuple[str, ...]
    input_type: str
    output_types: tuple[str, ...]


@dataclass(frozen=True)
class StoredSettings:
    """A task's settings and current configuration version, as stored; immutable.

    Attributes:
        name: The task name.
        sampling_value: Records sampled per round.
        payload: The current ``config_payload``; never changed here.
        agreement_overrides: The target thresholds by output type.
        reset_setting_keys: The marks of the settings reset and not saved again.
    """

    name: str
    sampling_value: int
    payload: Mapping[str, Any]
    agreement_overrides: Mapping[str, float]
    reset_setting_keys: tuple[str, ...]

    @classmethod
    def from_payload(
        cls,
        *,
        name: str,
        sampling_value: int,
        payload: Mapping[str, Any],
        agreement_overrides: Mapping[str, float],
        reset_setting_keys: Sequence[str],
    ) -> "StoredSettings":
        """Return the stored settings over a deep copy of ``payload``."""
        return cls(
            name=name,
            sampling_value=sampling_value,
            payload=copy.deepcopy(payload),
            agreement_overrides=dict(agreement_overrides),
            reset_setting_keys=tuple(reset_setting_keys),
        )

    @property
    def selection(self) -> SettingsSelection:
        """The stored three choices."""
        return SettingsSelection(
            tuple(self.payload["categories"]),
            str(self.payload["input_type"]),
            tuple(self.payload["outputs"]),
        )

    @property
    def field_roles(self) -> dict[str, FieldRole]:
        """The stored columns and roles in the stored order; ``unused`` ones are not stored.

        A configuration from before the order was stored has only the object's own, which
        PostgreSQL does not keep.
        """
        roles: dict[str, FieldRole] = dict(self.payload.get("field_role_map") or {})
        ordered = {name: roles[name] for name in self.field_order or () if name in roles}
        return ordered | roles

    @property
    def field_order(self) -> list[str] | None:
        """The stored order of the columns with a role, or ``None`` when none was stored."""
        order = self.payload.get("field_order")
        return list(order) if isinstance(order, list) else None

    @property
    def list_title(self) -> str | None:
        """The stored list-title column, or ``None`` for automatic."""
        title = self.payload.get("list_title")
        return title if isinstance(title, str) else None

    @property
    def thread_field_map(self) -> dict[str, str | None] | None:
        """The stored thread columns with snake_case keys, or ``None``."""
        thread = self.payload.get("thread_field_map")
        return dict(thread) if isinstance(thread, Mapping) else None

    @property
    def row_source(self) -> list[str | int]:
        """The stored path to the records inside the dataset file."""
        return list(self.payload.get("row_source") or [])

    @property
    def dataset_record_count(self) -> int:
        """The declared record count."""
        return int(self.payload["dataset_record_count"])

    @property
    def config_file_name(self) -> str | None:
        """The stored configuration file name, or ``None`` when none was saved."""
        name = self.payload.get("config_file_name")
        return name if isinstance(name, str) else None

    @property
    def item_names(self) -> list[str]:
        """The stored names of a pair's inputs, as written; none when the input is no pair."""
        return list(self.payload.get("item_names") or [])

    @property
    def prefill_fields(self) -> dict[str, str]:
        """The declared prefill column of each output type; no page shows or sets it."""
        return dict(self.payload.get("prefill_fields") or {})

    def config(self) -> dict[str, Any]:
        """Return the stored whole configuration, as a fresh copy.

        Returns:
            ``input_type``, ``item_names`` when stored, and ``outputs``: one
            ``{"type", "config"}`` per stored output type, in order.
        """
        document: dict[str, Any] = {"input_type": self.payload["input_type"]}
        if "item_names" in self.payload:
            document["item_names"] = list(self.payload["item_names"])
        fragments: Mapping[str, Any] = self.payload.get("output_configs") or {}
        document["outputs"] = [
            {"type": key, "config": fragments.get(key, {})} for key in self.payload["outputs"]
        ]
        return copy.deepcopy(document)


def revision_of(updated_at: datetime) -> str:
    """Return the ``revision`` of an aware ``updated_at``: UTC, microseconds, ``Z``.

    Raises:
        ValueError: ``updated_at`` is naive.
    """
    if updated_at.tzinfo is None:
        raise ValueError("revision_of needs an aware datetime")
    return updated_at.astimezone(UTC).strftime(_REVISION_FORMAT)


def updated_at_of(revision: str) -> datetime | None:
    """Return the aware UTC instant a ``revision`` names, or ``None`` when it is malformed."""
    if _REVISION.fullmatch(revision) is None:
        return None
    try:
        return datetime.strptime(revision, _REVISION_FORMAT).replace(tzinfo=UTC)
    except ValueError:
        return None


def check_basic_info(
    name: str,
    selection: SettingsSelection,
    field_roles: Mapping[str, FieldRole],
    list_title: str | None,
    thread: TaskThreadFields | None,
    rules: TaskCreateRules,
    *,
    columns: Collection[str] | None,
    path: Path = (),
) -> list[CreateProblem]:
    """Check a basic-info request with task creation's rules on the task's own columns.

    Args:
        name: The task name sent.
        selection: The three choices sent.
        field_roles: Each column and its role as sent.
        list_title: The list-title column as sent, or ``None`` for automatic.
        thread: The thread column and its sub-fields as sent, or ``None``.
        rules: The creation options to check against.
        columns: The columns that are public in every file, or ``None`` when that is not known
            here, because the files are only on their way.
        path: Where the section is in the request.

    Returns:
        The name, the first step's choice, then the columns (``not_a_column`` at the position in
        ``fieldRoles``, ``input_count_mismatch`` under ``fieldRoles``, the list title under
        ``listTitle``, the thread column under ``threadFields``); empty when the request may be
        saved.
    """
    problems = check_task_name(name, path)
    problems.extend(
        check_first_step(
            selection.categories, selection.input_type, selection.output_types, rules, path
        )
    )
    problems.extend(
        check_columns(
            field_roles,
            selection.input_type,
            list_title,
            thread,
            rules,
            path,
            is_new=False,
            columns=columns,
        )
    )
    return problems


def check_config(
    document: object, selection: SettingsSelection, rules: TaskCreateRules
) -> list[CreateProblem]:
    """Check a whole configuration against a choice, with its paths under ``config``."""
    chosen = TaskSelection(selection.input_type, selection.output_types)
    return [
        CreateProblem(("config", *problem.path), problem.code)
        for problem in validate_task_config(document, chosen, rules.config)
    ]


def check_composed_config(
    document: Mapping[str, Any],
    selection: SettingsSelection,
    stored: StoredSettings,
    rules: TaskCreateRules,
) -> list[CreateProblem]:
    """Check a configuration of ``compose_config``, except settings that are only carried over.

    A draft may be older than a rule its settings break. Saving another section is not refused
    for that: while the output types stay as stored, the problems of an output whose settings
    are exactly the stored ones are left out. Other output types are checked with everything.
    """
    problems = check_config(document, selection, rules)
    if selection.output_types != stored.selection.output_types:
        return problems
    pairs = zip(document["outputs"], stored.config()["outputs"], strict=True)
    carried = {("config", "outputs", index) for index, (new, old) in enumerate(pairs) if new == old}
    return [problem for problem in problems if problem.path[:3] not in carried]


def config_file_name_of(value: str) -> str:
    """Return the last path segment of a file name, after any slash or backslash."""
    return re.split(r"[/\\]", value)[-1]


def check_config_file_name(value: str) -> list[CreateProblem]:
    """Check a configuration file name; only its last path segment is kept.

    Returns:
        ``invalid_characters`` when any character is a control character, else ``blank``
        when the last segment is empty once trimmed, else ``too_long`` when it is over
        ``CONFIG_FILE_NAME_MAX_LENGTH``; each at ``configFileName``. Empty when it passes.
    """
    path: tuple[str] = ("configFileName",)
    if any(unicodedata.category(char) == "Cc" for char in value):
        return [CreateProblem(path, "invalid_characters")]
    name = config_file_name_of(value)
    if not name.strip():
        return [CreateProblem(path, "blank")]
    if len(name) > CONFIG_FILE_NAME_MAX_LENGTH:
        return [CreateProblem(path, "too_long")]
    return []


def check_label_config(
    document: object,
    config_file_name: str | None,
    stored: StoredSettings,
    rules: TaskCreateRules,
) -> list[CreateProblem]:
    """Check a label-settings request against the stored choice.

    Args:
        document: The whole configuration sent.
        config_file_name: The file name sent, or ``None`` to keep the stored one.
        stored: The task's stored settings; its input and output types apply.
        rules: The declarations to check against.

    Returns:
        The configuration's problems under ``config``, then the file name's.
    """
    problems = check_config(document, stored.selection, rules)
    if config_file_name is not None:
        problems.extend(check_config_file_name(config_file_name))
    return problems


def order_outputs(document: Mapping[str, Any], output_types: Sequence[str]) -> dict[str, Any]:
    """Return a checked whole configuration with ``outputs`` in ``output_types`` order."""
    ordered = dict(document)
    rank = {key: index for index, key in enumerate(output_types)}
    ordered["outputs"] = sorted(document["outputs"], key=lambda item: rank[item["type"]])
    return copy.deepcopy(ordered)


def input_columns_changed(before: Mapping[str, FieldRole], after: Mapping[str, FieldRole]) -> bool:
    """Return whether other columns are the inputs; their order comes from the files."""
    return {name for name, role in before.items() if role == "input"} != {
        name for name, role in after.items() if role == "input"
    }


def _with_source(
    key: str, fragment: dict[str, Any], chosen: Sequence[str], catalog: TaskConfigCatalog
) -> dict[str, Any]:
    source = catalog.declarations[key].entity_source
    if source is None:
        return fragment
    if source.output_type in chosen:
        fragment[source.key] = source.output_type
    else:
        fragment.pop(source.key, None)
    return fragment


def compose_config(
    stored: StoredSettings,
    selection: SettingsSelection,
    catalog: TaskConfigCatalog,
    locale: str,
    *,
    reset_item_names: bool = False,
) -> dict[str, Any]:
    """Return the whole configuration a basic-info save stores for a new choice.

    An output type still chosen keeps its stored fragment, one no longer chosen is
    dropped and a new one gets its declared default in ``locale``; ``outputs`` follow
    ``selection``. A declared entity-source key is set to its source output type when that
    is chosen and removed otherwise. A new input type resets ``item_names`` to one empty
    name per item, or drops them when it has none; an unchanged one keeps them unless
    ``reset_item_names``.

    Args:
        stored: The task's stored settings; not changed.
        selection: The new three choices; already checked.
        catalog: The declarations and item-name counts.
        locale: The request's language, for the defaults of ``text`` fields.
        reset_item_names: The items come from other columns or files, so their names go too.

    Returns:
        A fresh ``{"input_type", "item_names"?, "outputs"}`` document.

    Raises:
        KeyError: An output type in ``selection`` has no declaration (the checks rule it
            out) or ``locale`` is not supported.
    """
    kept = {item["type"]: item["config"] for item in stored.config()["outputs"]}
    outputs: list[dict[str, Any]] = []
    for key in selection.output_types:
        if key in kept:
            fragment = dict(kept[key])
        else:
            fragment = default_settings(catalog.declarations[key], catalog.common, locale)
        outputs.append(
            {"type": key, "config": _with_source(key, fragment, selection.output_types, catalog)}
        )
    document: dict[str, Any] = {"input_type": selection.input_type}
    stored_document = stored.config()
    if selection.input_type == stored.selection.input_type and not reset_item_names:
        if "item_names" in stored_document:
            document["item_names"] = stored_document["item_names"]
    elif selection.input_type in catalog.item_name_counts:
        document["item_names"] = [""] * catalog.item_name_counts[selection.input_type]
    document["outputs"] = outputs
    return copy.deepcopy(document)
