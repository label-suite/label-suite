"""How one decoded value becomes text (spec 04-02 §題目怎麼呈現 第 9 條).

Pure functions every reader of an item's values shares. A number is a text as well:
``public_values`` keeps its spelling in a type of its own under ``str``. Only the service may
import that type, so it is told by not being a plain ``str``.
"""

import re

__all__ = ["is_number", "readable", "scalar_text"]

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
