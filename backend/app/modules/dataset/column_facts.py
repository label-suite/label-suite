"""What a whole file has in each public column: the shape of its values and whether any is missing.

The import counts it while it reads a file, so that opening one item never has to look at the
rest (change annotation-answering D1). Shapes are judged as the New Task page judges them
(``prefill-shapes.ts``, ``prefill-scan.ts``, ``merge-prefill.ts``), and
``tests/contracts/prefill_source_cases.json`` holds both sides to it. The one difference is a
triple whose ends have no position: it is one here, and nothing the page knows.

Pure functions. They look at the shape of a value and never at a task or an output type (Hard
Rule 5). The facts hold no value and the caller names the public columns, so nothing about
another one ever gets in (Hard Rule 6).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal, get_args

from app.modules.dataset.reading_rules import is_answer

__all__ = [
    "ColumnFacts",
    "ColumnFactsScan",
    "ColumnShape",
    "Judged",
    "ends",
    "is_position",
    "judge",
    "merge_facts",
    "read_facts",
    "stored_facts",
    "value_shape",
]

type ColumnShape = Literal[
    "label",
    "number",
    "label_list",
    "label_paths",
    "number_map",
    "spans",
    "triples",
    "mixed_lists",
    "other",
    "empty",
]
"""``mixed_lists`` mixes labels and paths, ``other`` is anything else no output type takes, and
``empty`` has no value at all, or nothing but empty lists."""

_SHAPES = frozenset(get_args(ColumnShape.__value__))
_LISTS = frozenset({"label_list", "label_paths"})
_ENTITIES = frozenset({"spans", "empty"})
_NUMBERS = frozenset({int, float})
"""``bool`` is an ``int`` to ``isinstance`` and no number here, so types are compared."""


@dataclass(frozen=True, slots=True)
class ColumnFacts:
    """What all records have in one public column.

    Attributes:
        shape: The one shape of its values; empty lists have none.
        complete: Every record has a value; an empty list is one.
        sound: No label and no path holds something that is no text, and no path is empty.
        objects: Some value is a list with an object in it.
        unplaced: Every value is a list of entities and some entity has only a type and a text.
            The shape is ``other`` then, as it was before this was counted, so an older version
            reads the same facts and prefills nothing.
    """

    shape: ColumnShape
    complete: bool
    sound: bool
    objects: bool
    unplaced: bool = False


type Judged = tuple[ColumnShape, bool, bool]
"""The shape, whether it is sound, and whether it is a list with an entity without a place."""

_LABEL: Judged = ("label", True, False)
_NUMBER: Judged = ("number", True, False)
_OTHER: Judged = ("other", True, False)
_EMPTY: Judged = ("empty", True, False)
_UNPLACED: Judged = ("other", True, True)


def is_position(item: Mapping[str, object]) -> bool:
    """Return whether an object says where a piece of text begins and ends."""
    return type(item.get("start")) in _NUMBERS and type(item.get("end")) in _NUMBERS


def _is_span(item: Mapping[str, object]) -> bool:
    return type(item.get("label")) is str and is_position(item)


def _is_entity(item: Mapping[str, object]) -> bool:
    """Return whether it is a span, or an entity with only a type and a text."""
    if type(item.get("label")) is not str:
        return False
    is_unplaced = item.get("start") is None and item.get("end") is None
    return type(item.get("text")) is str if is_unplaced else is_position(item)


def _is_part(item: object) -> bool:
    if type(item) is str:
        return True
    if not isinstance(item, dict) or type(item.get("text")) is not str:
        return False
    return is_position(item) or (item.get("start") is None and item.get("end") is None)


def ends(item: Mapping[str, object]) -> tuple[object, object]:
    """Return the two ends of a triple, in either spelling."""
    if "e1" in item:
        return item["e1"], item.get("e2")
    return item.get("subj"), item.get("obj")


def _is_triple(item: Mapping[str, object]) -> bool:
    first, second = ends(item)
    return _is_part(first) and _is_part(second) and _is_part(item.get("rel"))


def _judged_list(items: list[Any]) -> Judged:
    kinds = set(map(type, items))
    if kinds == {str}:
        return "label_list", True, False
    if kinds == {dict}:
        if all(map(_is_span, items)):
            return "spans", True, False
        if all(map(_is_entity, items)):
            return _UNPLACED
        return ("triples", True, False) if all(map(_is_triple, items)) else _OTHER
    if kinds == {list}:
        return "label_paths", all(set(map(type, path)) == {str} for path in items), False
    if list in kinds:
        return "mixed_lists", True, False
    return _OTHER if dict in kinds else ("label_list", False, False)


def judge(value: object) -> Judged | None:
    """Return the shape of a value and whether it is sound; ``None`` without a value."""
    kind = type(value)
    if kind in _NUMBERS:  # first: a dataset may have millions of them, and none is missing
        return _NUMBER
    if not is_answer(value):
        return None
    if kind is str:
        return _LABEL
    if isinstance(value, list):
        return _judged_list(value) if value else _EMPTY
    if isinstance(value, dict):
        return ("number_map", True, False) if set(map(type, value.values())) <= _NUMBERS else _OTHER
    return _OTHER


def value_shape(value: object) -> ColumnShape | None:
    """Return the shape of one decoded JSON value without building anything from it.

    Args:
        value: The value; numbers are ``int`` or ``float``.

    Returns:
        ``None`` when there is no value, ``empty`` for an empty list, else the shape.
    """
    judged = judge(value)
    return None if judged is None else judged[0]


class _Column:
    """One column of the file being read."""

    __slots__ = (
        "first",
        "has_unplaced",
        "is_complete",
        "is_sound",
        "mixes",
        "mixes_lists",
        "objects",
        "only_entities",
    )

    def __init__(self) -> None:
        self.first: ColumnShape | None = None
        self.mixes = False
        self.mixes_lists = False
        self.is_complete = True
        self.is_sound = True
        self.objects = False
        self.has_unplaced = False
        self.only_entities = True

    def differ(self, shape: ColumnShape) -> None:
        """Take a shape that is not the first one, by the rules of ``ColumnScan.add``."""
        if shape == "empty":
            return
        if shape == "mixed_lists":
            self.mixes_lists = True
        elif self.first is None:
            self.first = shape
        else:
            self.mixes = True
            self.mixes_lists = self.mixes_lists or {self.first, shape} == _LISTS

    def facts(self) -> ColumnFacts:
        shape: ColumnShape = self.first or "empty"
        if self.mixes_lists:
            shape = "mixed_lists"
        elif self.mixes:
            shape = "other"
        is_sound = self.is_sound or shape not in _LISTS
        unplaced = self.has_unplaced and self.only_entities
        return ColumnFacts(shape, self.is_complete, is_sound, self.objects, unplaced)


class ColumnFactsScan:
    """Adds up the facts of one file, record by record; it keeps no value.

    Args:
        public: The public columns; no other one is looked at.
    """

    def __init__(self, public: Sequence[str]) -> None:
        self._columns = {name: _Column() for name in public}
        self._names: Sequence[str] | None = None
        self._places: list[tuple[int, _Column]] = []
        self._is_empty = True

    def add(self, names: Sequence[str], values: Sequence[object]) -> None:
        """Take one record.

        Args:
            names: Its columns; the same object as for the record before saves work.
            values: The decoded value of each.
        """
        self._is_empty = False
        if names is not self._names:
            self._locate(names)
        for index, column in self._places:
            value = values[index]
            judged = judge(value)
            if judged is None:
                column.is_complete = False
                continue
            shape, is_sound, is_unplaced = judged
            if shape != column.first:
                column.differ(shape)
            if not is_sound:
                column.is_sound = False
            if is_unplaced:
                column.has_unplaced = True
            elif shape not in _ENTITIES:
                column.only_entities = False
            if not column.objects and type(value) is list and dict in map(type, value):
                column.objects = True

    def _locate(self, names: Sequence[str]) -> None:
        self._names = names
        self._places = [
            (index, self._columns[name])
            for index, name in enumerate(names)
            if name in self._columns
        ]
        for name in self._columns.keys() - set(names):
            self._columns[name].is_complete = False

    def result(self) -> Mapping[str, ColumnFacts]:
        """Return the facts of every public column, or none for a file without records."""
        if self._is_empty:
            return {}
        return {name: column.facts() for name, column in self._columns.items()}


def _merged_shape(shape: ColumnShape, following: ColumnShape) -> ColumnShape:
    if following in (shape, "empty"):
        return shape
    if shape == "empty":
        return following
    if "mixed_lists" in (shape, following) or {shape, following} == _LISTS:
        return "mixed_lists"
    return "other"


def _holds_entities(facts: ColumnFacts) -> bool:
    return facts.unplaced or facts.shape in _ENTITIES


def _merged(facts: ColumnFacts, following: ColumnFacts) -> ColumnFacts:
    shape = _merged_shape(facts.shape, following.shape)
    return ColumnFacts(
        shape,
        facts.complete and following.complete,
        (facts.sound and following.sound) or shape not in _LISTS,
        facts.objects or following.objects,
        (facts.unplaced or following.unplaced)
        and _holds_entities(facts)
        and _holds_entities(following),
    )


def merge_facts(files: Sequence[Mapping[str, ColumnFacts]]) -> Mapping[str, ColumnFacts]:
    """Return the facts of several files together, as if they were one.

    Args:
        files: The facts of every file that has records, in source order. A file without
            facts has to be dealt with before: what it lacks cannot be seen here.

    Returns:
        One entry per column of any file; one that a file does not have is not complete.
    """
    merged: dict[str, ColumnFacts] = {}
    for facts in files:
        for name, each in facts.items():
            merged[name] = _merged(merged[name], each) if name in merged else each
    return {
        name: facts if all(name in file for file in files) else replace(facts, complete=False)
        for name, facts in merged.items()
    }


def stored_facts(facts: Mapping[str, ColumnFacts]) -> dict[str, dict[str, object]]:
    """Return the facts as ``dataset_import_batch.public_column_facts`` stores them."""
    return {
        name: {
            "shape": each.shape,
            "complete": each.complete,
            "sound": each.sound,
            "objects": each.objects,
            **({"unplaced": True} if each.unplaced else {}),
        }
        for name, each in facts.items()
    }


def read_facts(stored: object) -> Mapping[str, ColumnFacts]:
    """Return stored facts; one that is not noted does not hold, and no other key matters.

    Raises:
        RuntimeError: They are not what ``stored_facts`` writes; the message names no column.
    """
    if not isinstance(stored, Mapping):
        raise RuntimeError("stored column facts cannot be read")
    facts: dict[str, ColumnFacts] = {}
    for name, each in stored.items():
        flags = [each.get(key) for key in ("complete", "sound", "objects")] if each else []
        if len(flags) != 3 or each.get("shape") not in _SHAPES:
            raise RuntimeError("stored column facts cannot be read")
        if not all(isinstance(flag, bool) for flag in flags):
            raise RuntimeError("stored column facts cannot be read")
        complete, sound, objects = flags
        unplaced = each.get("unplaced") is True
        facts[name] = ColumnFacts(each["shape"], complete, sound, objects, unplaced)
    return facts
