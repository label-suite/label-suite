"""Which column prefills each output type of a task (spec 04-02 §預填, §整合預覽的宣告預填欄位).

A pure function of the frozen settings and of what was counted over the whole dataset, so the
answer is the same for every item and every annotator. The New Task page works the same out in
the browser (``plan-prefill.ts``) before there is a dataset here;
``tests/contracts/prefill_source_cases.json`` holds both to one list of cases. Output types are
told by the shapes and the ``entitySource`` of their declarations, never by name (Hard Rule 5).
A column that cannot be used is left out without a reason, which must not get anywhere (Hard
Rule 6).
"""

from collections.abc import Iterable, Mapping
from typing import Protocol

from app.modules.task.output_settings_rules import OutputSettingsEntry
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["WholeColumn", "declared_column", "prefill_sources"]

_LISTS = frozenset({"label_list", "label_paths"})


class WholeColumn(Protocol):
    """What the dataset module counted of one public column over all records."""

    @property
    def shape(self) -> str:
        """The shape of its values."""

    @property
    def complete(self) -> bool:
        """Whether every record has a value."""

    @property
    def sound(self) -> bool:
        """Whether every label and path can be read."""

    @property
    def objects(self) -> bool:
        """Whether some value is a list with an object in it."""

    @property
    def unplaced(self) -> bool:
        """Whether it holds only entities, some of which have no place."""


def _takes(entry: OutputSettingsEntry, shape: str) -> bool:
    shapes = frozenset(entry.prefill.shapes) if entry.prefill is not None else frozenset[str]()
    if shape == "mixed_lists":
        return not _LISTS.isdisjoint(shapes)
    return shape in shapes or (shape == "label" and "text" in shapes)


def _matched(
    columns: Iterable[tuple[str, WholeColumn]], chosen: Mapping[str, OutputSettingsEntry]
) -> dict[str, str]:
    """Return the one column of each output type; two that fit one type both go nowhere."""
    found: dict[str, list[str]] = {}
    for name, column in columns:
        takers = [key for key, entry in chosen.items() if _takes(entry, column.shape)]
        if len(takers) == 1:
            found.setdefault(takers[0], []).append(name)
    return {key: names[0] for key, names in found.items() if len(names) == 1}


def _linked(declarations: Mapping[str, OutputSettingsEntry]) -> frozenset[str]:
    """Return the output types that mark entities and the ones that connect those."""
    return frozenset(
        key
        for entry in declarations.values()
        if entry.entity_source is not None
        for key in (entry.key, entry.entity_source.output_type)
    )


def prefill_sources(
    config: StoredSettings,
    facts: Mapping[str, WholeColumn],
    declarations: Mapping[str, OutputSettingsEntry],
    *,
    unplaced: frozenset[str],
) -> Mapping[str, str]:
    """Return the column each output type is prefilled from, in the order of the settings.

    Args:
        config: The settings frozen for the cycle.
        facts: The public columns of the whole dataset version; none when it was not counted.
        declarations: Every output type that is declared.
        unplaced: The output types whose marks may lack a place (``unplaced_spans``). In a
            dialogue the page can tell where such an entity is, so there a declared column of
            them is taken.

    Returns:
        One entry per output type that has a column which fits it alone, has a value in every
        record and can be read. Matching comes first: a column that lacks a value still keeps
        its place, and no other one takes it.
    """
    roles = config.field_roles
    chosen = {key: declarations[key] for key in config.payload["outputs"] if key in declarations}
    outputs = [(name, facts[name]) for name in roles if roles[name] == "output" and name in facts]
    sources = _matched(outputs, chosen)
    has_objects = any(
        facts[name].objects for name in roles if roles[name] == "input" and name in facts
    )
    for key in _linked(declarations) & chosen.keys():
        declared = config.prefill_fields.get(key)
        if declared is None:
            if has_objects:
                sources.pop(key, None)
            continue
        # A declared column counts alone: when it may not be used, nothing takes its place.
        sources.pop(key, None)
        if declared not in facts or not _may_be_declared(config, declared):
            continue
        column = facts[declared]
        may_lack = config.thread_field_map is not None and not config.item_names
        is_unplaced = may_lack and column.unplaced and key in unplaced
        if is_unplaced or _takes(chosen[key], column.shape):
            sources[key] = declared
    return {
        key: sources[key] for key in chosen if key in sources and _is_usable(facts[sources[key]])
    }


def declared_column(
    config: StoredSettings, facts: Mapping[str, WholeColumn], output_type: str
) -> str | None:
    """Return the column that names the entities of an output type the task does not have.

    A reviewer chooses from them when he corrects relations (spec 04-02 §修正控制項的初始值要從哪裡
    來 第 3 條). The column has to be one the annotator sees whole and has to have a value in every
    record; otherwise there is none, and nothing says why.

    Args:
        config: The settings frozen for the cycle.
        facts: The public columns of the whole dataset version; none when it was not counted.
        output_type: The output type whose entities they are.
    """
    declared = config.prefill_fields.get(output_type)
    if declared is None or declared not in facts or not facts[declared].complete:
        return None
    return declared if _may_be_declared(config, declared) else None


def _may_be_declared(config: StoredSettings, column: str) -> bool:
    """Return whether the annotator sees the whole column.

    Of the dialogue they see only what the settings point at; entities taken from its turns
    would show another member (Hard Rule 6).
    """
    thread = config.thread_field_map
    if thread is not None and thread["column"] == column:
        return False
    return config.field_roles.get(column) in ("input", "evidence")


def _is_usable(column: WholeColumn) -> bool:
    return column.complete and column.sound and column.shape != "mixed_lists"
