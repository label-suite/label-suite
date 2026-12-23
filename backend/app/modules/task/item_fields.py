"""What an annotator may read of an item, and how it becomes text.

Spec 04-02 §題目怎麼呈現 第 9、10 條, §對話串資料的整合預覽 第 22 條. Pure functions over what
``public_values`` returned. They look at the shape of a value and never at a task or an output
type (Hard Rule 5). A decoded value is ``None``, a boolean, a text, a list or an object. A
number is a text as well: ``public_values`` keeps its spelling in a type of its own under
``str``. Only the service may import that type, so it is told by not being a plain ``str``.
"""

import json
import re
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field

from app.modules.task.schemas import ItemFieldFormat, ItemFieldRole
from app.modules.task.task_settings_rules import StoredSettings

__all__ = [
    "INDENTED_JSON_MAX_BYTES",
    "ContentColumn",
    "ItemField",
    "content_columns",
    "is_number",
    "item_fields",
    "readable",
    "scalar_text",
    "thread_value",
]

INDENTED_JSON_MAX_BYTES = 2_097_152
"""The most bytes the indented JSON of one item may have, all its fields together."""

_HALF_CHARACTER = re.compile("[\ud800-\udfff]")


def readable(text: str) -> str:
    """Replace each half of a surrogate pair, which no response can carry, by one character."""
    return _HALF_CHARACTER.sub("�", text)


def is_number(value: object) -> bool:
    """Return whether the value is a number in the spelling of the file."""
    return isinstance(value, str) and type(value) is not str


def scalar_text(value: object) -> str | None:
    """Return a text, a number or a boolean as text, and ``None`` for anything else."""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value) if isinstance(value, str) else None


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
    """

    name: str = field(repr=False)
    role: ItemFieldRole
    thread: Mapping[str, str | None] | None = field(repr=False)


@dataclass(frozen=True, slots=True)
class ItemField:
    """One field of a question.

    Attributes:
        name: The column.
        role: Whether it is the input or a reference.
        format: ``json`` for a list or an object, else ``text``.
        text: The whole value; empty without one, which is never told apart.
    """

    name: str = field(repr=False)
    role: ItemFieldRole
    format: ItemFieldFormat
    text: str = field(repr=False)


def content_columns(config: StoredSettings) -> tuple[ContentColumn, ...]:
    """Return the inputs and references in the declared order; nothing says there is more."""
    thread = config.thread_field_map
    return tuple(
        ContentColumn(
            name, role, thread if thread is not None and thread["column"] == name else None
        )
        for name, role in config.field_roles.items()
        if role in ("input", "evidence")
    )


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
    shown = [
        values.get(column.name)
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
        text = "" if value is None else scalar_text(value)
        fields.append(
            ItemField(column.name, column.role, "json", next(written))
            if text is None
            else ItemField(column.name, column.role, "text", readable(text))
        )
    return tuple(fields)
