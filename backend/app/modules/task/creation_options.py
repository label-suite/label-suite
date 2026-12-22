"""The New Task creation options (task-new-basics design 決策 1; Hard Rule 5).

``creation_options.json`` lists the categories (each with its names, how its output types
are chosen, its dry-run sample ratio and the catalog keys of those output types, in
order), the input types (each
with its names and how many input fields it takes) and the cues for guessing input fields.
Output types are referred to by their key in the output-type catalog and are named from
there. Every catalog key must sit in exactly one category, so a retired output type cannot
appear. The file is read and checked against the catalog when this module is imported;
every problem is collected and raised together, so a broken file stops the service from
starting instead of failing on a request.
"""

import json
import re
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Any, Literal

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog

__all__ = [
    "CONFIG_FILE_MAX_BYTES",
    "CREATE_REPLAY_WINDOW",
    "CREATION_OPTIONS_FILE",
    "DATASET_FILE_MAX_BYTES",
    "DATASET_FILES_MAX_COUNT",
    "DATASET_MAX_COLUMNS",
    "DATASET_MAX_RECORDS",
    "DATASET_MIN_RECORDS",
    "DATASET_RECORD_MAX_BYTES",
    "DATASET_TOTAL_MAX_BYTES",
    "GUIDELINE_ATTACHMENTS_MAX_COUNT",
    "GUIDELINE_ATTACHMENT_MAX_BYTES",
    "GUIDELINE_TEXT_MAX_LENGTH",
    "ITEM_NAME_MAX_LENGTH",
    "PREFILL_DISTINCT_VALUES_MAX",
    "REVIEW_BASIS_MAX_LENGTH",
    "TASK_CREATION_OPTIONS",
    "TASK_NAME_MAX_LENGTH",
    "AutoInputGuessEntry",
    "CategoryEntry",
    "InputTypeEntry",
    "Selection",
    "TaskCreationOptions",
    "TaskCreationOptionsError",
]

CREATION_OPTIONS_FILE = Path(__file__).resolve().parent / "creation_options.json"
"""The creation-options data file shipped with the task module."""

TASK_NAME_MAX_LENGTH = 100
"""The most characters a task name may have."""

DATASET_FILE_MAX_BYTES = 200 * 1024 * 1024
"""The largest dataset file, in bytes; a larger file is refused on its own."""

DATASET_MIN_RECORDS = 2
"""The fewest records the merged dataset may have."""

DATASET_FILES_MAX_COUNT = 10
"""The most source files of one dataset; also the most supporting documents."""

DATASET_TOTAL_MAX_BYTES = 400 * 1024 * 1024
"""The most bytes of all source files together."""

DATASET_MAX_RECORDS = 200_000
"""The most records of all source files together; only objects count."""

DATASET_RECORD_MAX_BYTES = 1024 * 1024
"""The most bytes one record takes in its source file."""

DATASET_MAX_COLUMNS = 1_000
"""The most first-level columns of one source file."""

REVIEW_BASIS_MAX_LENGTH = 500
"""The most code points of a review's reasons, without the white space around them."""

CONFIG_FILE_MAX_BYTES = 1_048_576
"""The largest settings file step two reads, in bytes; a larger one is not read."""

ITEM_NAME_MAX_LENGTH = 100
"""The most code points of each item-pair name in the task settings."""

PREFILL_DISTINCT_VALUES_MAX = 500
"""The most distinct values a single-label column may seed; one more is a data error."""

GUIDELINE_TEXT_MAX_LENGTH = 10_000
"""The most code points of each guideline text (annotator and reviewer alike)."""

GUIDELINE_ATTACHMENTS_MAX_COUNT = 10
"""The most attachments each guideline group may have."""

GUIDELINE_ATTACHMENT_MAX_BYTES = 20_971_520
"""The largest guideline attachment, in bytes (20 MB)."""

CREATE_REPLAY_WINDOW = timedelta(hours=24)
"""How long a create request's ``Idempotency-Key`` replays the task it created."""

Selection = Literal["single", "multiple"]
"""How the output types of one category are chosen: one of them, or any number."""

_SELECTIONS: tuple[Selection, ...] = ("single", "multiple")
_KEY = re.compile(r"[a-z_]+")


class TaskCreationOptionsError(Exception):
    """The creation options break a rule; the message names every problem found."""


@dataclass(frozen=True)
class CategoryEntry:
    """One category: its key, names, selection, dry-run ratio and output-type keys in order.

    Attributes:
        key: The stable key, lower-case letters and underscores only.
        names: The name in each supported language.
        selection: How its output types are chosen.
        output_types: The catalog keys of its output types, in order.
        dry_run_sample_ratio: The share of the dataset step three pre-fills as the
            per-round sample when this category is chosen; above 0 and below 1.
    """

    key: str
    names: Mapping[str, str]
    selection: Selection
    output_types: tuple[str, ...]
    dry_run_sample_ratio: float

    def name(self, locale: str) -> str:
        """Return the name in ``locale``; ``KeyError`` for an unsupported one."""
        return self.names[locale]


@dataclass(frozen=True)
class InputTypeEntry:
    """One input type: its key, names and the number of input fields it takes.

    Attributes:
        key: The stable key, the task configuration's ``input_type``.
        names: The name in each supported language.
        input_field_count: How many input fields it takes exactly; positive.
        item_name_fallbacks: One name per input field, each in every supported language,
            used when the dataset gives none; ``None`` when the input type has no item
            names. Present whenever it takes more than one input field.
    """

    key: str
    names: Mapping[str, str]
    input_field_count: int
    item_name_fallbacks: tuple[Mapping[str, str], ...] | None = None

    def name(self, locale: str) -> str:
        """Return the name in ``locale``; ``KeyError`` for an unsupported one."""
        return self.names[locale]

    def item_names(self, locale: str) -> tuple[str, ...] | None:
        """Return the fallback item names in ``locale``, or ``None`` when it has none.

        Raises:
            KeyError: ``locale`` is not supported.
        """
        if self.item_name_fallbacks is None:
            return None
        return tuple(names[locale] for names in self.item_name_fallbacks)


@dataclass(frozen=True)
class AutoInputGuessEntry:
    """The rule for guessing input fields from column names.

    Attributes:
        cues: Lower-case words; a column whose name contains one is a candidate.
        limit_without_input_type: How many input fields to guess before an input type is
            chosen; positive.
    """

    cues: tuple[str, ...]
    limit_without_input_type: int


def _is_positive(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _is_ratio(value: object) -> bool:
    """Whether ``value`` is a JSON number above 0 and below 1; a boolean is not a number."""
    return isinstance(value, int | float) and not isinstance(value, bool) and 0 < value < 1


def _items(data: Mapping[str, Any], field: str, problems: list[str]) -> list[Any]:
    """Return the non-empty list ``data[field]``; record a problem and return [] otherwise."""
    items = data.get(field)
    if not isinstance(items, list) or not items:
        problems.append(f"{field} is not a non-empty list")
        return []
    return items


def _entry(where: str, entry: object, problems: list[str]) -> Mapping[str, Any] | None:
    """Check the key and names every entry has; return the entry when it is an object."""
    if not isinstance(entry, Mapping):
        problems.append(f"{where} is not an object")
        return None
    key = entry.get("key")
    if not isinstance(key, str) or _KEY.fullmatch(key) is None:
        problems.append(f"{where} key {key!r} is not lower-case letters and '_'")
    names = entry.get("name")
    for locale in SUPPORTED_LOCALES:
        name = names.get(locale) if isinstance(names, Mapping) else None
        if not isinstance(name, str) or not name:
            problems.append(f"{where} has no {locale} name")
    return entry


def _repeats(where: str, keys: list[Any], problems: list[str]) -> None:
    counts = Counter(map(str, keys))
    problems.extend(f"{where} key {key!r} repeats" for key, n in counts.items() if n > 1)


def _check_category_values(where: str, entry: Mapping[str, Any], problems: list[str]) -> None:
    """Check a category's ``selection`` and ``dryRunSampleRatio``, naming the category."""
    selection = entry.get("selection")
    if selection not in _SELECTIONS:
        problems.append(f"{where} selection {selection!r} is not single or multiple")
    ratio = entry.get("dryRunSampleRatio")
    if not _is_ratio(ratio):
        problems.append(
            f"{where} {entry.get('key')!r} dryRunSampleRatio {ratio!r} "
            "is not a number above 0 and below 1"
        )


def _check_categories(
    raw: list[Any], catalog: OutputTypeCatalog, problems: list[str]
) -> list[Mapping[str, Any]]:
    entries: list[Mapping[str, Any]] = []
    placed: Counter[str] = Counter()
    for index, item in enumerate(raw):
        where = f"categories[{index}]"
        entry = _entry(where, item, problems)
        if entry is None:
            continue
        entries.append(entry)
        _check_category_values(where, entry, problems)
        output_types = entry.get("outputTypes")
        if not isinstance(output_types, list) or not output_types:
            problems.append(f"{where} outputTypes is not a non-empty list")
            continue
        for key in output_types:
            if not isinstance(key, str) or not catalog.is_known(key):
                problems.append(f"{where} refers to {key!r}, which is not in the catalog")
            else:
                placed[key] += 1
    _repeats("categories", [entry.get("key") for entry in entries], problems)
    for key in catalog.keys():
        if placed[key] == 0:
            problems.append(f"output type {key!r} is in no category")
        elif placed[key] > 1:
            problems.append(f"output type {key!r} is in more than one category")
    return entries


def _names_in_every_language(where: str, names: object, problems: list[str]) -> None:
    for locale in SUPPORTED_LOCALES:
        name = names.get(locale) if isinstance(names, Mapping) else None
        if not isinstance(name, str) or not name.strip():
            problems.append(f"{where} has no {locale} name")


def _check_item_names(where: str, entry: Mapping[str, Any], problems: list[str]) -> None:
    count = entry.get("inputFieldCount")
    names = entry.get("itemNames")
    if names is None:
        if isinstance(count, int) and count > 1:
            problems.append(f"{where} takes {count} input fields but has no itemNames")
        return
    if not isinstance(names, list) or len(names) != count:
        problems.append(f"{where} itemNames is not a list of {count} names")
        return
    for index, item in enumerate(names):
        _names_in_every_language(f"{where} itemNames[{index}]", item, problems)


def _check_input_types(raw: list[Any], problems: list[str]) -> list[Mapping[str, Any]]:
    entries: list[Mapping[str, Any]] = []
    for index, item in enumerate(raw):
        where = f"inputTypes[{index}]"
        entry = _entry(where, item, problems)
        if entry is None:
            continue
        entries.append(entry)
        if not _is_positive(entry.get("inputFieldCount")):
            problems.append(f"{where} inputFieldCount is not a positive integer")
        _check_item_names(where, entry, problems)
    _repeats("inputTypes", [entry.get("key") for entry in entries], problems)
    return entries


def _check_guess(raw: object, problems: list[str]) -> Mapping[str, Any]:
    if not isinstance(raw, Mapping):
        problems.append("autoInputGuess is not an object")
        return {}
    cues = raw.get("cues")
    if not isinstance(cues, list):
        problems.append("autoInputGuess cues is not a list")
    else:
        for cue in cues:
            if not isinstance(cue, str) or not cue:
                problems.append(f"cue {cue!r} is not a non-empty string")
            elif cue != cue.lower():
                problems.append(f"cue {cue!r} is not lower-case")
        problems.extend(
            f"cue {cue!r} repeats" for cue, count in Counter(map(str, cues)).items() if count > 1
        )
    if not _is_positive(raw.get("limitWithoutInputType")):
        problems.append("autoInputGuess limitWithoutInputType is not a positive integer")
    return raw


def _names(entry: Mapping[str, Any]) -> Mapping[str, str]:
    return {locale: str(entry["name"][locale]) for locale in SUPPORTED_LOCALES}


def _item_names(entry: Mapping[str, Any]) -> tuple[Mapping[str, str], ...] | None:
    names = entry.get("itemNames")
    if names is None:
        return None
    return tuple({locale: str(item[locale]) for locale in SUPPORTED_LOCALES} for item in names)


def _selection(value: object) -> Selection:
    for selection in _SELECTIONS:
        if selection == value:
            return selection
    raise TaskCreationOptionsError(f"selection {value!r} is not single or multiple")


class TaskCreationOptions:
    """The categories, input types and guess rule in configuration order; immutable.

    Build one with ``load`` (a file) or ``from_data`` (parsed data, for tests).
    """

    def __init__(
        self,
        categories: tuple[CategoryEntry, ...],
        input_types: tuple[InputTypeEntry, ...],
        auto_input_guess: AutoInputGuessEntry,
    ) -> None:
        self._categories = categories
        self._input_types = input_types
        self._auto_input_guess = auto_input_guess

    @classmethod
    def from_data(cls, data: Any, catalog: OutputTypeCatalog) -> "TaskCreationOptions":
        """Build the options from data shaped like ``creation_options.json``.

        Args:
            data: The parsed JSON value.
            catalog: The output-type catalog the categories refer to.

        Returns:
            The validated options.

        Raises:
            TaskCreationOptionsError: The data is not an object; a list is missing or
                empty; a key is not lower-case letters and underscores or repeats; a
                supported language has no name; a selection is not ``single`` or
                ``multiple``; a category refers to a key outside the catalog; a catalog key
                is in no category or in more than one; a count is not a positive integer;
                a category's ``dryRunSampleRatio`` is missing or not a number above 0
                and below 1; a cue is empty, not lower-case or repeated; or an input type's
                ``itemNames`` is missing while it takes more than one input field, is not
                one name per input field, or misses a supported language. The message
                names every problem found.
        """
        if not isinstance(data, Mapping):
            raise TaskCreationOptionsError("the creation options are not an object")
        problems: list[str] = []
        categories = _check_categories(_items(data, "categories", problems), catalog, problems)
        input_types = _check_input_types(_items(data, "inputTypes", problems), problems)
        guess = _check_guess(data.get("autoInputGuess"), problems)
        if problems:
            raise TaskCreationOptionsError("; ".join(problems))
        return cls(
            tuple(
                CategoryEntry(
                    key=str(entry["key"]),
                    names=_names(entry),
                    selection=_selection(entry["selection"]),
                    output_types=tuple(str(key) for key in entry["outputTypes"]),
                    dry_run_sample_ratio=float(entry["dryRunSampleRatio"]),
                )
                for entry in categories
            ),
            tuple(
                InputTypeEntry(
                    key=str(entry["key"]),
                    names=_names(entry),
                    input_field_count=int(entry["inputFieldCount"]),
                    item_name_fallbacks=_item_names(entry),
                )
                for entry in input_types
            ),
            AutoInputGuessEntry(
                cues=tuple(str(cue) for cue in guess["cues"]),
                limit_without_input_type=int(guess["limitWithoutInputType"]),
            ),
        )

    @classmethod
    def load(cls, path: Path, catalog: OutputTypeCatalog) -> "TaskCreationOptions":
        """Read and validate a creation-options file.

        Args:
            path: The JSON file.
            catalog: The output-type catalog the categories refer to.

        Returns:
            The validated options.

        Raises:
            OSError: The file cannot be read.
            json.JSONDecodeError: The file is not JSON.
            TaskCreationOptionsError: The content breaks a rule (see ``from_data``).
        """
        return cls.from_data(json.loads(path.read_text(encoding="utf-8")), catalog)

    def categories(self) -> tuple[CategoryEntry, ...]:
        """Return the categories in configuration order."""
        return self._categories

    def input_types(self) -> tuple[InputTypeEntry, ...]:
        """Return the input types in configuration order."""
        return self._input_types

    def auto_input_guess(self) -> AutoInputGuessEntry:
        """Return the rule for guessing input fields."""
        return self._auto_input_guess


TASK_CREATION_OPTIONS = TaskCreationOptions.load(CREATION_OPTIONS_FILE, OUTPUT_TYPE_CATALOG)
"""The shipped options, loaded and checked against the catalog when the module is imported."""
