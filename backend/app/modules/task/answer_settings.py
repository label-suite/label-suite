"""What a task's settings ask of an answer (annotation-submission D7).

``answer_rules`` reads the settings of a run once, for ``answer_check``. Which field holds what
comes from what ``output_types.json`` and ``output_settings.json`` register for an output type,
never from its name (Hard Rule 5). An old version of the settings may hold entries that no longer
pass a save; what cannot be read is left out, so that nobody can choose it.
"""

from collections.abc import Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Protocol

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.answer_values import dimension_names
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_settings_rules import OutputSettingsEntry, is_number
from app.modules.task.output_types import OutputTypeCatalog

__all__ = ["AnswerRules", "AnsweredOutput", "OutputRules", "answer_rules", "published_rules"]


class AnsweredOutput(Protocol):
    """An output type of the task, as ``workspace_settings.WorkspaceOutput`` gives it."""

    @property
    def entry(self) -> OutputSettingsEntry:
        """Its declaration."""

    @property
    def settings(self) -> Mapping[str, Any]:
        """The stored values of its own fields."""

    @property
    def allows_bypass(self) -> bool:
        """Whether it can be answered with "unable to determine"."""


type _Path = tuple[str, ...]


@dataclass(frozen=True, slots=True)
class OutputRules:
    """What the settings say about one output type.

    Attributes:
        answer: The shape and the rules of its answer.
        allows_bypass: Whether it can be answered with "unable to determine".
        follows: The output type its entities come from when the task has both.
        options: The paths of the labels, or the types of a relation, to choose from.
        most_entries: The most labels one answer may have; 0 for no limit.
        ranges: The lowest and the highest score of each dimension.
        longest: The most characters of a text; 0 for no limit.
        may_overlap: Whether two spans may share characters.
    """

    answer: AnswerFormat
    allows_bypass: bool
    follows: str | None
    options: frozenset[_Path] = field(repr=False)
    most_entries: float
    ranges: Mapping[str, tuple[float, float]] = field(repr=False)
    longest: float
    may_overlap: bool


@dataclass(frozen=True, slots=True)
class AnswerRules:
    """What the settings of a run ask of an answer; made by ``answer_rules``.

    Attributes:
        types: The output types.
        dimensions: The dimensions of each scoring output type.
        outputs: The output types of the task in its order; none when its settings are
            incomplete.
    """

    types: OutputTypeCatalog = field(repr=False)
    dimensions: Mapping[str, tuple[str, ...]] = field(repr=False)
    outputs: Mapping[str, OutputRules]


_BOUNDS = ("name", "min", "max")
"""The parts of a dimension that an answer is compared with; its step is none of them."""


def _named(value: Any, key: str) -> Iterator[tuple[Mapping[str, Any], str]]:
    """Yield each object of a list with its name; an old version may hold others, which are none."""
    for each in value if isinstance(value, list) else ():
        if isinstance(each, Mapping) and isinstance(each.get(key), str):
            yield each, each[key]


def _list_options(value: Any) -> Iterator[_Path]:
    return ((name,) for _, name in _named(value, "name"))


def _tag_options(value: Any) -> Iterator[_Path]:
    tags = value if isinstance(value, list) else ()
    return ((tag,) for tag in tags if isinstance(tag, str))


def _tree_options(value: Any) -> Iterator[_Path]:
    """Yield the path of every node, a branch as well: the ids from its root on."""
    left: list[tuple[_Path, Any]] = [((), value)]
    while left:
        above, nodes = left.pop()
        for node, name in _named(nodes, "id"):
            yield (*above, name)
            left.append(((*above, name), node.get("children")))


_OPTIONS: Mapping[str, Callable[[Any], Iterator[_Path]]] = {
    "label_list": _list_options,
    "label_tree": _tree_options,
    "tag_list": _tag_options,
}
"""How each kind of field a ``label_setting`` may name writes what there is to choose from."""


def _options(output: AnsweredOutput, setting: str | None) -> frozenset[_Path]:
    for each in output.entry.fields:
        if each.key == setting:
            return frozenset(_OPTIONS[each.kind](output.settings.get(each.key)))
    return frozenset()


def _ranges(output: AnsweredOutput) -> dict[str, tuple[float, float]]:
    """Return the bounds of each dimension, from the fields ``dimension_names`` reads."""
    found: dict[str, tuple[float, float]] = {}
    stored: list[Mapping[str, Any]]
    for each in output.entry.fields:
        if each.kind == "dimension":
            keys = each.constraints["dimensionKeys"]
            stored = [{part: output.settings.get(keys[part]) for part in _BOUNDS}]
        elif each.kind == "dimension_list":
            stored = [one for one, _ in _named(output.settings.get(each.key), "name")]
        else:
            continue
        for one in stored:
            name, low, high = (one.get(part) for part in _BOUNDS)
            if is_number(low) and is_number(high):
                found[str(name)] = (low, high)
    return found


def _limit(output: AnsweredOutput, setting: str | None) -> float:
    value = None if setting is None else output.settings.get(setting)
    return value if is_number(value) and value > 0 else 0


def _selection_setting(entry: OutputSettingsEntry) -> str | None:
    """Return the field with the most labels one answer may have."""
    return None if entry.prefill is None else entry.prefill.selection_limit


def published_rules(entry: OutputSettingsEntry, answer: AnswerFormat) -> dict[str, object]:
    """Return what the browser needs to judge an answer as ``answer_rules`` does.

    An output type may have two fields of the same kind, and only the registered one is right;
    so the browser is told its key and never picks one by its kind. These are the
    ``answer_rules`` of the catalog and the field ``answer_rules`` takes the most labels from.

    Args:
        entry: The declaration of an output type.
        answer: Its registered format.
    """
    return {
        "max_paths": answer.max_paths,
        "positions_required": answer.positions_required,
        "overlap_setting": answer.overlap_setting,
        "label_setting": answer.label_setting,
        "length_setting": answer.length_setting,
        "selection_setting": _selection_setting(entry),
    }


def answer_rules(
    outputs: Sequence[AnsweredOutput], types: OutputTypeCatalog, settings: OutputSettingsCatalog
) -> AnswerRules:
    """Return what the settings ask of an answer.

    Args:
        outputs: The output types of the task in its order, whose settings were found complete;
            none when they are not.
        types: The output types of the platform.
        settings: What each of them declares.
    """
    rules: dict[str, OutputRules] = {}
    for output in outputs:
        entry, answer = output.entry, types.answer_format(output.entry.key)
        rules[entry.key] = OutputRules(
            answer=answer,
            allows_bypass=output.allows_bypass,
            follows=None if entry.entity_source is None else entry.entity_source.output_type,
            options=_options(output, answer.label_setting),
            most_entries=_limit(output, _selection_setting(entry)),
            ranges=_ranges(output),
            longest=_limit(output, answer.length_setting),
            may_overlap=answer.overlap_setting is not None
            and output.settings.get(answer.overlap_setting) is True,
        )
    config = {
        "outputs": [output.entry.key for output in outputs],
        "output_configs": {output.entry.key: output.settings for output in outputs},
    }
    return AnswerRules(types, dimension_names(config, settings), rules)
