"""What an annotator may read of an item, and how it becomes text.

Spec 04-02 §題目怎麼呈現 第 9、10 條, §對話串資料的整合預覽 第 22 條. Pure functions over what
``public_values`` returned. They look at the shape of a value and never at a task or an output
type (Hard Rule 5). A decoded value is ``None``, a boolean, a text, a list or an object; a number
is a text in its spelling (``value_text``).
"""

import json
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field

from app.modules.task.item_turns import ItemTurn, item_turns
from app.modules.task.schemas import ItemFieldFormat, ItemFieldRole
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.value_text import is_number, readable, scalar_text

__all__ = [
    "INDENTED_JSON_MAX_BYTES",
    "ContentColumn",
    "ItemField",
    "content_columns",
    "item_fields",
    "thread_value",
]

INDENTED_JSON_MAX_BYTES = 2_097_152
"""The most bytes the indented JSON of one item may have, all its fields together."""


def thread_value(thread: Mapping[str, str | None], value: object) -> object:
    """Return what may be shown of a thread column: only what the settings point at.

    Args:
        thread: The stored thread columns.
        value: The value of the thread column.

    Returns:
        A text, a number or a boolean unchanged. For a list with an object in it, one object per
        turn with the named members that are a text, a number or a boolean, in the order of the
        file; it is empty for a turn that is no object. ``None``, as without a value, for
        everything else. Nothing tells that something was left out.
    """
    if scalar_text(value) is not None:
        return value
    if not isinstance(value, list) or not any(isinstance(turn, dict) for turn in value):
        return None
    named = {name for part, name in thread.items() if part != "column" and name is not None}
    return [
        {
            name: member
            for name, member in turn.items()
            if name in named and scalar_text(member) is not None
        }
        if isinstance(turn, dict)
        else {}
        for turn in value
    ]


@dataclass(frozen=True, slots=True)
class ContentColumn:
    """A column an annotator sees in a question.

    Attributes:
        name: The column.
        role: Whether it is the input or a reference.
        thread: The stored thread columns when it holds the thread, else ``None``.
        is_dialogue: Whether its turns are given one by one: it holds the thread and is the one
            input. Settings that name a thread in a pair only choose what is shown of it.
    """

    name: str = field(repr=False)
    role: ItemFieldRole
    thread: Mapping[str, str | None] | None = field(repr=False)
    is_dialogue: bool


@dataclass(frozen=True, slots=True)
class ItemField:
    """One field of a question.

    Attributes:
        name: The column.
        role: Whether it is the input or a reference.
        format: ``turns`` for a dialogue; ``raw_turns`` for an input with a list of objects that
            the settings do not say how to read; ``json`` for any other list or object, else
            ``text``.
        text: The whole value; empty without one, which is never told apart, and for ``turns``.
        turns: The turns of a dialogue, none when no turn has a text; else ``None``.
    """

    name: str = field(repr=False)
    role: ItemFieldRole
    format: ItemFieldFormat
    text: str = field(repr=False)
    turns: tuple[ItemTurn, ...] | None = field(default=None, repr=False)


def content_columns(config: StoredSettings) -> tuple[ContentColumn, ...]:
    """Return the inputs and references in the declared order; nothing says there is more."""
    thread = config.thread_field_map
    columns: list[ContentColumn] = []
    for name, role in config.field_roles.items():
        if role in ("input", "evidence"):
            own = thread if thread is not None and thread["column"] == name else None
            is_dialogue = own is not None and role == "input" and not config.item_names
            columns.append(ContentColumn(name, role, own, is_dialogue))
    return tuple(columns)


def _json_string(text: str) -> str:
    return json.dumps(readable(text), ensure_ascii=False)


def _members(
    value: Mapping[str, object] | Sequence[object], colon: str
) -> Iterator[tuple[str, object]]:
    if isinstance(value, Mapping):
        return ((_json_string(name) + colon, member) for name, member in value.items())
    return (("", member) for member in value)


def _leaf(value: object) -> str:
    """Write a value without members.

    Raises:
        TypeError: It is not a decoded JSON value; the message does not repeat it.
    """
    if value is None:
        return "null"
    if isinstance(value, dict):
        return "{}"
    if isinstance(value, list):
        return "[]"
    if isinstance(value, str) and not is_number(value):
        return _json_string(value)
    text = scalar_text(value)
    if text is None:
        raise TypeError("a value is not decoded JSON")
    return text


def _json_pieces(value: object, *, indented: bool) -> Iterator[str]:
    """Yield the JSON text of a value, two spaces a level or no blank at all.

    It keeps its own stack instead of calling itself, so no depth makes it fail, and it writes
    numbers in their spelling, which the standard encoder cannot.
    """
    colon = ": " if indented else ":"
    open_: list[tuple[Iterator[tuple[str, object]], str]] = []

    def line() -> str:
        return "\n" + "  " * len(open_) if indented else ""

    while True:
        if isinstance(value, dict | list) and value:
            yield "{" if isinstance(value, dict) else "["
            open_.append((_members(value, colon), "}" if isinstance(value, dict) else "]"))
            comma = ""
        else:
            yield _leaf(value)
            comma = ","
        while open_:
            members, closing = open_[-1]
            following = next(members, None)
            if following is not None:
                name, value = following
                yield comma + line() + name
                break
            open_.pop()
            yield line() + closing
            comma = ","
        else:
            return


def _indented(values: Sequence[object]) -> list[str] | None:
    """Return the indented text of each value, or ``None`` once all of them are too long."""
    left = INDENTED_JSON_MAX_BYTES
    texts: list[str] = []
    for value in values:
        pieces: list[str] = []
        for piece in _json_pieces(value, indented=True):
            left -= len(piece.encode())
            if left < 0:
                return None
            pieces.append(piece)
        texts.append("".join(pieces))
    return texts


def item_fields(
    columns: Sequence[ContentColumn], values: Mapping[str, object]
) -> tuple[ItemField, ...]:
    """Return the fields of one item: the same columns in the same order for every item.

    Lists and objects are indented as long as all of them together stay within
    ``INDENTED_JSON_MAX_BYTES``, else none of them is: which one comes first never matters, and
    the text is whole either way. This takes up to a second for the largest item.

    Args:
        columns: The columns of ``content_columns``.
        values: The item's public values, at least those of the columns.

    Raises:
        TypeError: A value is not decoded JSON; a programming error.
    """
    dialogues = {
        column.name: item_turns(column.thread, values.get(column.name))
        for column in columns
        if column.is_dialogue and column.thread is not None
    }
    shown = [
        None
        if dialogues.get(column.name) is not None
        else values.get(column.name)
        if column.thread is None
        else thread_value(column.thread, values.get(column.name))
        for column in columns
    ]
    nested = [value for value in shown if value is not None and scalar_text(value) is None]
    texts = _indented(nested)
    if texts is None:
        texts = ["".join(_json_pieces(value, indented=False)) for value in nested]
    written = iter(texts)
    fields: list[ItemField] = []
    for column, value in zip(columns, shown, strict=True):
        turns = dialogues.get(column.name)
        if turns is not None:
            fields.append(ItemField(column.name, column.role, "turns", "", turns))
            continue
        text = "" if value is None else scalar_text(value)
        if text is not None:
            fields.append(ItemField(column.name, column.role, "text", readable(text)))
            continue
        is_raw = column.role == "input" and isinstance(value, list) and dict in map(type, value)
        kind: ItemFieldFormat = "raw_turns" if is_raw else "json"
        fields.append(ItemField(column.name, column.role, kind, next(written)))
    return tuple(fields)
