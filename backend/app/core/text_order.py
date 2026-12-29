"""The one order of names and of sample IDs on the platform (issue #1370; spec 03-01 §表頭排序).

A text is turned into a key, and the keys are compared character by character; a shorter one that
is the start of another comes first. The kinds of characters are, in order: anything that is none
of the following, the digits 0 to 9, Latin letters, Han characters by their strokes as counted in
Taiwan, and Han characters the table of strokes does not have.

No text may be sorted by a database: SQLite and PostgreSQL disagree, and so do two versions of
PostgreSQL. A key may be, once it is stored: it holds neither U+0000 nor half a surrogate pair,
and its bytes in UTF-8 (``COLLATE "C"`` in PostgreSQL) sort as it does here.
"""

import re
import unicodedata
from functools import cache
from pathlib import Path
from threading import Lock
from typing import NewType

__all__ = ["SampleIdKey", "TextKey", "exact_key", "forget_strokes", "sample_id_key", "text_key"]

TextKey = NewType("TextKey", str)
"""A key to compare with others of its kind: never shown, logged or sent."""
SampleIdKey = NewType("SampleIdKey", str)
"""The same for sample IDs; it does not compare with a ``TextKey``."""

STROKES = Path(__file__).parent / "data/han_strokes.tsv"
"""Made by ``scripts/build-han-strokes.py``."""

# The first character of a unit says its kind, so a unit of one kind never meets another's value.
_OTHER = "!"
_END = " "
"""Closes a letter; before any mark, so that a letter comes before itself with a mark."""
_BEYOND_Z = "{"
_FIRST_HAN = 0x10000
_UNKNOWN_HAN = "\U000f0000"
"""After every character of the table, which has about 102,000."""

_BY_HAND = "\x00"
"""In no unit."""
_MOST_UNITS = 150_000
"""More than any real list holds; it only keeps made-up texts from filling the memory."""

_DIGITS = frozenset("0123456789")
_LETTERS = frozenset("abcdefghijklmnopqrstuvwxyz")
_VISIBLE_FORMATS = re.compile("[\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\U000110bd\U000110cd]")
_FILLERS = re.compile(
    "[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180f\ufe00-\ufe0f\U000e0100-\U000e01ef]"
)
"""Characters without a width that Unicode does not count among the format characters."""
_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")
_WHOLE_NUMBER = re.compile("[0-9]+")

_reading = Lock()


@cache
def _read_strokes() -> dict[str, int]:
    lines = STROKES.read_text(encoding="utf-8").splitlines()
    rows = (line.partition("\t")[2] for line in lines if not line.startswith("#"))
    return {character: place for place, character in enumerate("".join(rows))}


def _places() -> dict[str, int]:
    """Return the place of every character of the table; one thread reads it, the others wait."""
    with _reading:
        return _read_strokes()


def forget_strokes() -> None:
    """Read the table again at the next use; only for tests."""
    _read_strokes.cache_clear()
    _CLOSED_UNITS.clear()


def _is_unseen(character: str) -> bool:
    if " " <= character <= "~":
        return False
    category = unicodedata.category(character)
    if category == "Cc":
        return not character.isspace()
    if category == "Cf":
        return not _VISIBLE_FORMATS.match(character)
    return _FILLERS.match(character) is not None


def _is_han(character: str) -> bool:
    """Return whether a character that is not in the table is a Han character all the same.

    Unicode keeps planes 2 and 3 for them, so one that is newer than the table counts as well.
    """
    return character == "々" or "\U00020000" <= character <= "\U0003fffd"


def _unit(character: str) -> str:
    """Return what one character is compared by; that of a letter still has to be closed."""
    if character in _DIGITS or character in _LETTERS:
        return character
    place = _places().get(character)
    if place is not None:
        return chr(_FIRST_HAN + place)
    if _is_han(character):
        return _UNKNOWN_HAN + character
    base, *marks = list(unicodedata.normalize("NFD", character))
    if base in _LETTERS:
        return base + "".join(marks)
    if unicodedata.name(base, "").startswith("LATIN "):
        return _BEYOND_Z + base + "".join(marks)
    return _OTHER + character


def _is_letter(unit: str) -> bool:
    return "a" <= unit[0] <= _BEYOND_Z


class _ClosedUnits(dict[int, str]):
    """The closed unit of each character met so far, for ``str.translate``.

    ``_BY_HAND`` stands for a character that has none, because what is next to it matters.
    """

    def __missing__(self, code: int) -> str:
        character = chr(code)
        if (
            unicodedata.combining(character)
            or _is_unseen(character)
            or _UNSTORABLE.match(character)
        ):
            unit = _BY_HAND
        else:
            unit = _unit(character)
            unit += _END if _is_letter(unit) else ""
        if len(self) < _MOST_UNITS:
            self[code] = unit
        return unit


_CLOSED_UNITS = _ClosedUnits()


def _folded(value: str) -> str:
    """Return the text without case and widths."""
    return unicodedata.normalize("NFKC", unicodedata.normalize("NFKC", value).casefold())


def _plain(value: str) -> str:
    """Return the text without case, widths and characters nobody sees."""
    text = _folded(value)
    seen = "".join(character for character in text if not _is_unseen(character))
    # What stood on both sides of an unseen character may be one character now.
    text = text if len(seen) == len(text) else unicodedata.normalize("NFKC", seen)
    return _UNSTORABLE.sub("\ufffd", text)


def text_key(value: str) -> TextKey:
    """Return the key of a name, a person's name or an email address.

    Case, full or half width and characters without a width make no difference; put
    ``exact_key`` last among the ties to tell such texts apart. The language of the interface
    has no part in it. The first use reads the table of strokes.

    Args:
        value: The text as it is shown.

    Raises:
        OSError: The table of strokes cannot be read. There is no other order to fall back to.
    """
    units = _folded(value).translate(_CLOSED_UNITS)
    return TextKey(_by_hand(value) if _BY_HAND in units else units)


def _by_hand(value: str) -> str:
    """Return the key of a text with marks or unseen characters, one character at a time."""
    units: list[str] = []
    is_open = False
    for character in _plain(value):
        if is_open and unicodedata.combining(character):
            units.append(character)
            continue
        if is_open:
            units.append(_END)
        unit = _unit(character)
        is_open = _is_letter(unit)
        units.append(unit)
    if is_open:
        units.append(_END)
    return "".join(units)


def sample_id_key(value: str) -> SampleIdKey:
    """Return the key of a sample ID: whole numbers first and by size, the others as names.

    A number may have any count of digits, and zeros in front of it make no difference. The key
    is one string that can be stored, like that of ``text_key``.

    Raises:
        OSError: As for ``text_key``.
    """
    text = _plain(value)
    if _WHOLE_NUMBER.fullmatch(text):
        digits = text.lstrip("0")
        return SampleIdKey(f"0{len(digits):012}{digits}")
    return SampleIdKey("1" + text_key(value))


def exact_key(value: str) -> TextKey:
    """Return the text itself by the codes of its characters, only for the end of the ties."""
    return TextKey(_UNSTORABLE.sub("\ufffd", value))
