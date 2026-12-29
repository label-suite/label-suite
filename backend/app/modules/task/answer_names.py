"""What the labels of an answer are called (task-progress-results §答案; reviewer-list-rows D4).

An answer keeps a label as the path the settings had when its run was published: the name of a
plain label, and the ids from the root on for one of a tree. The names come from the same frozen
settings, so a path that is not there means that something stored is broken. Two nodes of one name
stay two labels: they are counted by their path and only named at the end.

Pure functions for both pages that show answers: no database, no service, no response
(``tests/lint/test_answer_reader_only.py``). How a name is written is up to the page.
"""

from collections.abc import Iterator, Mapping, Sequence
from typing import Any

__all__ = ["LabelNames"]

type _Path = tuple[str, ...]
type _Labels = Iterator[tuple[_Path, _Path]]


def _named(value: Any) -> _Labels:
    """Yield each label of a flat list, which is stored by its name."""
    for each in value if isinstance(value, list) else ():
        if isinstance(each, Mapping) and isinstance(each.get("name"), str):
            yield (each["name"],), (each["name"],)


def _tags(value: Any) -> _Labels:
    for each in value if isinstance(value, list) else ():
        if isinstance(each, str):
            yield (each,), (each,)


def _nodes(value: Any) -> _Labels:
    """Yield each node of a tree with its names from the root on, a parent before its children."""
    waiting: list[tuple[_Path, _Path, Any]] = [((), (), value)]
    while waiting:
        ids, names, node = waiting.pop()
        if isinstance(node, Mapping):
            if not isinstance(node.get("id"), str) or not isinstance(node.get("name"), str):
                continue
            ids, names = (*ids, node["id"]), (*names, node["name"])
            yield ids, names
            node = node.get("children")
        if isinstance(node, list):
            waiting += [(ids, names, child) for child in reversed(node)]


_KINDS = {"label_list": _named, "label_tree": _nodes, "tag_list": _tags}
"""How each kind of settings field that holds labels writes them (``answer_formats``)."""


class LabelNames:
    """The labels of one output type.

    Args:
        kind: The kind of the settings field that holds them; ``None`` when it has none.
        value: What the frozen settings store in it.

    Raises:
        KeyError: ``kind`` is not a kind that holds labels.
    """

    def __init__(self, kind: str | None = None, value: Any = None) -> None:
        self._names: dict[_Path, _Path] = {}
        self._places: dict[_Path, int] = {}
        for stored, names in _KINDS[kind](value) if kind is not None else ():
            if stored not in self._names:
                self._places[stored] = len(self._names)
                self._names[stored] = names

    def path(self, stored: Sequence[str]) -> tuple[str, ...]:
        """Return the name of every level of a label.

        Raises:
            LookupError: The settings have no such label; the message does not name it.
        """
        return self._found(self._names, stored)

    def place(self, stored: Sequence[str]) -> int:
        """Return where the settings list a label, from 0.

        Raises:
            LookupError: The settings have no such label; the message does not name it.
        """
        return self._found(self._places, stored)

    @staticmethod
    def _found[T](labels: Mapping[_Path, T], stored: Sequence[str]) -> T:
        found = labels.get(tuple(stored))
        if found is None:
            raise LookupError("an answer has a label the settings do not have")
        return found
