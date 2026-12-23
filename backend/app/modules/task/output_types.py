"""The platform's output-type catalog (task-list design 決策 5; clarification D2).

``output_types.json`` lists every output type in order: its ``key``, its tag ``group`` and
its name in each supported language, its ``iaa_metric``, and optionally the
``iaa_calculator`` that computes its trial-round IAA (``iaa_calculators.py``). It is the one
source of the list, its order and its names; no code branches on a single output type (Hard
Rule 5). The file is read and validated when this module is imported, so a broken catalog
stops the service from starting instead of failing on a request.

``iaa_metric`` registers the agreement metric and its default threshold
(iaa-metric-registry design D1). The three ways to write it are the three states an output
type can be in: ``null`` (never an automatic metric), an object with only ``name`` (a
metric without a threshold yet), and an object with ``name`` and ``default_threshold``.

``presentation`` and ``answer_rules`` register the shape of its answer (``answer_formats.py``).
They are read by the code that checks answers and are in no response.
"""

import json
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.answer_formats import AnswerFormat, answer_format, answer_format_problems
from app.modules.task.schemas import OutputTypeOption

__all__ = [
    "CATALOG_FILE",
    "OUTPUT_TYPE_CATALOG",
    "IaaMetric",
    "OutputTypeCatalog",
    "OutputTypeCatalogError",
    "get_output_type_catalog",
]

CATALOG_FILE = Path(__file__).resolve().parent / "output_types.json"
"""The catalog data file shipped with the task module."""

_KEY = re.compile(r"[a-z_]+")
_METRIC_FIELDS = frozenset({"name", "default_threshold"})


class OutputTypeCatalogError(Exception):
    """The catalog data breaks a rule; the message names every problem found."""


@dataclass(frozen=True)
class IaaMetric:
    """The agreement metric registered for one output type.

    Attributes:
        names: The metric's name in each supported language.
        default_threshold: The platform's threshold, 0 to 1; ``None`` when the output type
            has no threshold yet. Never replace that ``None`` with a number.
    """

    names: Mapping[str, str]
    default_threshold: float | None


@dataclass(frozen=True)
class _OutputType:
    key: str
    group: str
    names: Mapping[str, str]
    iaa_calculator: str | None
    iaa_metric: IaaMetric | None
    answer_format: AnswerFormat | None


def _is_threshold(value: object) -> bool:
    """Return whether ``value`` is a number from 0 to 1; a boolean and NaN are not."""
    return isinstance(value, int | float) and not isinstance(value, bool) and 0 <= value <= 1


def _metric_problems(entry: Mapping[str, Any]) -> list[str]:
    """Return what is wrong with the ``iaa_metric`` of one raw entry."""
    if "iaa_metric" not in entry:
        return ["has no iaa_metric; write null when it never has an automatic metric"]
    metric = entry["iaa_metric"]
    if metric is None:
        return []
    if not isinstance(metric, Mapping):
        return ["has an iaa_metric that is neither null nor an object"]
    # A misspelt field must not read as "no threshold yet".
    problems = [
        f"has an unknown iaa_metric field {field!r}"
        for field in metric
        if field not in _METRIC_FIELDS
    ]
    names = metric.get("name")
    for locale in SUPPORTED_LOCALES:
        name = names.get(locale) if isinstance(names, Mapping) else None
        if not isinstance(name, str) or not name:
            problems.append(f"has no {locale} iaa_metric name")
    if "default_threshold" in metric and not _is_threshold(metric["default_threshold"]):
        problems.append(
            "has a default_threshold that is not a number from 0 to 1; "
            "leave the field out when there is no threshold yet"
        )
    return problems


def _metric(raw: Mapping[str, Any] | None) -> IaaMetric | None:
    """Build the metric from a raw ``iaa_metric`` that has no problems."""
    if raw is None:
        return None
    return IaaMetric(
        names={locale: raw["name"][locale] for locale in SUPPORTED_LOCALES},
        default_threshold=float(raw["default_threshold"]) if "default_threshold" in raw else None,
    )


def _problems(index: int, entry: object) -> list[str]:
    """Return what is wrong with one raw entry; an empty list when nothing is."""
    if not isinstance(entry, Mapping):
        return [f"entry {index} is not an object"]
    problems: list[str] = []
    key = entry.get("key")
    if not isinstance(key, str) or _KEY.fullmatch(key) is None:
        problems.append(f"entry {index} has a key that is not lower-case letters and '_'")
    group = entry.get("group")
    if not isinstance(group, str) or not group:
        problems.append(f"entry {index} has no group")
    if "iaa_calculator" in entry:
        calculator = entry["iaa_calculator"]
        if not isinstance(calculator, str) or not calculator:
            problems.append(f"entry {index} has an iaa_calculator that is not a name")
    registered = [*_metric_problems(entry), *answer_format_problems(entry)]
    problems.extend(f"entry {index} ({key!r}) {problem}" for problem in registered)
    names = entry.get("name")
    if not isinstance(names, Mapping):
        return [*problems, f"entry {index} has no names"]
    for locale in SUPPORTED_LOCALES:
        name = names.get(locale)
        if not isinstance(name, str) or not name:
            problems.append(f"entry {index} has no {locale} name")
    return problems


class OutputTypeCatalog:
    """The output types in catalog order; immutable once built.

    Build one with ``load`` (the shipped file) or ``from_entries`` (any list, for tests).
    """

    def __init__(self, output_types: tuple[_OutputType, ...]) -> None:
        self._types = output_types
        self._by_key = {output_type.key: output_type for output_type in output_types}

    @classmethod
    def from_entries(cls, entries: Iterable[Any]) -> "OutputTypeCatalog":
        """Build a catalog from raw entries shaped like ``output_types.json``.

        Each entry is ``{"key": ..., "group": ..., "name": {"zh-TW": ..., "en": ...},
        "iaa_metric": ...}``, with an optional ``"iaa_calculator"`` name and the
        ``"presentation"`` and ``"answer_rules"`` of its answer; further fields are allowed
        and ignored here. ``iaa_metric`` is ``None`` or ``{"name": {"zh-TW": ...,
        "en": ...}, "default_threshold": ...}`` with the threshold optional, and allows no
        further field.

        Args:
            entries: The raw entries, in catalog order.

        Returns:
            The validated catalog.

        Raises:
            OutputTypeCatalogError: The list is empty, a key is not lower-case letters and
                underscores or repeats, a group is missing, a supported language has no
                name, an ``iaa_calculator`` is not a non-empty string, an ``iaa_metric`` is
                missing or breaks a rule above, or the answer is half registered or breaks a
                rule of ``answer_formats``.
        """
        raw = list(entries)
        problems = [problem for i, entry in enumerate(raw) for problem in _problems(i, entry)]
        if not raw:
            problems.append("the catalog lists no output type")
        if not problems:
            keys = [entry["key"] for entry in raw]
            problems.extend(
                f"key {key!r} repeats" for key in sorted(set(keys)) if keys.count(key) > 1
            )
        if problems:
            raise OutputTypeCatalogError("; ".join(problems))
        return cls(
            tuple(
                _OutputType(
                    key=entry["key"],
                    group=entry["group"],
                    names={locale: entry["name"][locale] for locale in SUPPORTED_LOCALES},
                    iaa_calculator=entry.get("iaa_calculator"),
                    iaa_metric=_metric(entry["iaa_metric"]),
                    answer_format=answer_format(entry),
                )
                for entry in raw
            )
        )

    @classmethod
    def load(cls, path: Path = CATALOG_FILE) -> "OutputTypeCatalog":
        """Read and validate the catalog file.

        Args:
            path: The JSON file; the shipped one by default.

        Returns:
            The validated catalog.

        Raises:
            OSError: The file cannot be read.
            json.JSONDecodeError: The file is not JSON.
            OutputTypeCatalogError: The file is not a list or an entry breaks a rule.
        """
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            raise OutputTypeCatalogError(f"{path.name} is not a list")
        return cls.from_entries(data)

    def keys(self) -> tuple[str, ...]:
        """Return every key in catalog order."""
        return tuple(output_type.key for output_type in self._types)

    def is_known(self, key: str) -> bool:
        """Return whether ``key`` is one of the catalog's keys."""
        return key in self._by_key

    def name(self, key: str, locale: str) -> str:
        """Return the name of ``key`` in ``locale``.

        Raises:
            KeyError: ``key`` is not in the catalog or ``locale`` is not supported.
        """
        return self._by_key[key].names[locale]

    def iaa_calculator(self, key: str) -> str | None:
        """Return the name of the implementation that computes the IAA of ``key``.

        ``None`` when the catalog names none, or when ``key`` is not in the catalog. Whether
        the name has an implementation is checked by ``iaa_calculators.py``.
        """
        output_type = self._by_key.get(key)
        return None if output_type is None else output_type.iaa_calculator

    def iaa_metric(self, key: str) -> IaaMetric | None:
        """Return the agreement metric registered for ``key``.

        ``None`` when the output type never has an automatic metric, or when ``key`` is not
        in the catalog. A metric without a threshold yet is an ``IaaMetric`` whose
        ``default_threshold`` is ``None``.
        """
        output_type = self._by_key.get(key)
        return None if output_type is None else output_type.iaa_metric

    def answer_format(self, key: str) -> AnswerFormat:
        """Return the shape and the rules of the answer to ``key``.

        Raises:
            ValueError: ``key`` is not in the catalog, or registers no answer format.
        """
        output_type = self._by_key.get(key)
        if output_type is None or output_type.answer_format is None:
            raise ValueError("the output type has no answer format")
        return output_type.answer_format

    def option(self, key: str, locale: str) -> OutputTypeOption:
        """Return one output type named in ``locale``, for a task that uses it.

        A key the platform no longer lists is named by itself and belongs to no colour group.

        Raises:
            KeyError: ``locale`` is not supported.
        """
        known = self._by_key.get(key)
        if known is None:
            return OutputTypeOption(key=key, name=key, group="other")
        return OutputTypeOption(key=key, name=known.names[locale], group=known.group)

    def options(self, locale: str) -> tuple[OutputTypeOption, ...]:
        """Return every output type named in ``locale``, in catalog order.

        Raises:
            KeyError: ``locale`` is not supported.
        """
        return tuple(
            OutputTypeOption(key=t.key, name=t.names[locale], group=t.group) for t in self._types
        )


OUTPUT_TYPE_CATALOG = OutputTypeCatalog.load()
"""The shipped catalog, loaded and validated when the module is imported."""


def get_output_type_catalog() -> OutputTypeCatalog:
    """FastAPI dependency: the shipped catalog.

    Routes and services take the catalog through this dependency, so a test can serve a
    stand-in catalog with ``app.dependency_overrides``.
    """
    return OUTPUT_TYPE_CATALOG
