"""What an annotator may read of an item's values (spec 04-02 §對話串資料的整合預覽 第 22 條).

Pure functions over what ``public_values`` returned; they look at the shape of a value and never
at a task or an output type (Hard Rule 5). A decoded value is ``None``, a boolean, a text, a
list or an object. A number is a text as well: ``public_values`` keeps its spelling in a type of
its own under ``str``, which only the service may import, so it is told by not being a ``str``.
"""

import re
from collections.abc import Mapping

__all__ = ["is_number", "readable", "scalar_text", "thread_value"]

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
