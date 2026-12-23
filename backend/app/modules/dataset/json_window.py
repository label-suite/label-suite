"""A moving window over a JSON file, and a grammar check that stores nothing.

``TextWindow`` decodes a byte stream piece by piece and keeps only the text from its current
position on, so a file of any size is read in constant memory. ``skip_value`` moves past one
JSON value of any size without building it: the reader uses it for everything outside the
records and for a record it has to refuse. Outside the records it also notices a repeated
name (``json_names``). Neither ever puts file content in an exception.
"""

import json
import re
from codecs import getincrementaldecoder
from collections.abc import Callable
from contextlib import suppress
from typing import BinaryIO, cast

from app.modules.dataset.json_names import OpenNames

__all__ = [
    "JsonSyntaxError",
    "NotUtf8Error",
    "TextWindow",
    "match_end",
    "skip_name",
    "skip_value",
]

_MAX_SKIPPED_NESTING = 1_000_000
"""How deep skipped content may nest. A record within its size limit cannot reach it."""
_LONGEST_ESCAPE = 6
_LONGEST_LITERAL = len("Infinity")

_STRING = re.compile(r'(?:[^"\\\x00-\x1f]++|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*+')
_DIGITS = re.compile(r"[0-9]*+")
_NUMBER = r"-?+(?:0|[1-9][0-9]*+)(?:\.[0-9]++)?+(?:[eE][+-]?+[0-9]++)?+"
_PLAIN = rf'(?:{_NUMBER}|true|false|null|\[\]|\{{\}}|"[^"\\,\x00-\x1f]*+")'


def _patterns(space: str) -> tuple[re.Pattern[str], re.Pattern[str]]:
    run = rf"(?:[{space}]*+{_PLAIN}[{space}]*+,)*+"
    return re.compile(rf"[{space}]*+"), re.compile(run)


_DOCUMENT = _patterns(r" \t\n\r")
_LINE = _patterns(r" \t\r")


class JsonSyntaxError(Exception):
    """The text is not JSON; carries nothing about it."""


class NotUtf8Error(Exception):
    """The bytes are not UTF-8; carries nothing about them."""


def _refuse(_constant: str) -> object:
    raise ValueError


class _RepeatedNameError(Exception):
    """An object in the scanned value has the same name twice."""


def _unique(pairs: list[tuple[str, object]]) -> None:
    if len({name for name, _ in pairs}) != len(pairs):
        raise _RepeatedNameError


_scan = json.JSONDecoder(parse_constant=_refuse).raw_decode
_scan_unique = json.JSONDecoder(parse_constant=_refuse, object_pairs_hook=_unique).raw_decode
# Part of the standard library that is missing from its type stubs.
_scan_name = cast(Callable[[str, int, bool], tuple[str, int]], vars(json.decoder)["scanstring"])


def match_end(pattern: re.Pattern[str], text: str, pos: int) -> int:
    """Return where ``pattern`` stops matching from ``pos``; ``pos`` when it does not match."""
    match = pattern.match(text, pos)
    return pos if match is None else match.end()


class TextWindow:
    """The part of a UTF-8 stream from the current position on.

    Attributes:
        text: The decoded text held now. ``more`` replaces it, so read it again afterwards.
        pos: The current position in ``text``.

    Args:
        stream: The bytes, read from where the stream is.
        size: How many bytes to read at a time.
    """

    def __init__(self, stream: BinaryIO, size: int) -> None:
        self.text = ""
        self.pos = 0
        self._stream = stream
        self._size = size
        self._decoder = getincrementaldecoder("utf-8")("strict")
        self._bytes_read = 0
        self._dropped = 0
        self._ended = False
        self._scan_from = 0
        self._space, self._run = _DOCUMENT

    def one_line(self) -> None:
        """Treat a line feed as the end of the text instead of as white space."""
        self._space, self._run = _LINE

    def more(self) -> bool:
        """Drop the text before ``pos`` and add more after it, at least doubling the rest.

        Returns:
            Whether anything was added; ``False`` at the end of the stream.

        Raises:
            NotUtf8Error: The bytes are not UTF-8.
        """
        self._dropped += self.pos
        self.text = self.text[self.pos :]
        self.pos = 0
        held = len(self.text)
        while len(self.text) == held and not self._ended:
            chunk = self._stream.read(max(self._size, held))
            self._bytes_read += len(chunk)
            self._ended = not chunk
            try:
                piece = self._decoder.decode(chunk, final=self._ended)
            except UnicodeDecodeError:
                piece = None  # raised outside, so the error does not carry the bytes along
            if piece is None:
                raise NotUtf8Error
            self.text += piece
        return len(self.text) > held

    def byte_offset(self) -> int:
        """Return how many bytes of the stream come before ``pos``."""
        undecoded = len(self._decoder.getstate()[0])
        return self._bytes_read - undecoded - len(self.text[self.pos :].encode("utf-8"))

    def char(self) -> str:
        """Return the character at ``pos``, or ``""`` at the end."""
        if self.pos < len(self.text) or self.more():
            return self.text[self.pos]
        return ""

    def peek(self) -> str:
        """Move past JSON white space and return the character there, or ``""`` at the end."""
        while True:
            self.pos = match_end(self._space, self.text, self.pos)
            if self.pos < len(self.text):
                return self.text[self.pos]
            if not self.more():
                return ""

    def expect(self, wanted: str) -> None:
        """Move past white space and the character ``wanted``.

        Raises:
            JsonSyntaxError: Another character is there.
        """
        if self.peek() != wanted:
            raise JsonSyntaxError
        self.pos += 1

    def skip_run(self) -> int:
        """Move past plain values that end in a comma; return how many there were."""
        start = self.pos
        self.pos = match_end(self._run, self.text, self.pos)
        return self.text.count(",", start, self.pos)

    def skip_container(self, names: OpenNames | None) -> bool:
        """Move past an array or object that is whole in the window; return whether it was.

        A failed attempt is not repeated before the text held now is used up, so the file
        cannot make the reader scan the same text again and again.
        """
        if self._dropped + self.pos < self._scan_from:
            return False
        end = -1
        with suppress(ValueError, RecursionError):
            try:
                _, end = (_scan if names is None else _scan_unique)(self.text, self.pos)
            except _RepeatedNameError:
                _, end = _scan(self.text, self.pos)
                if names is not None:
                    names.repeated = True
        if names is not None and (end - self.pos) * 4 > names.limit:
            end = -1  # large enough for a name over the limit, so its names are read one by one
        if end < 0 or (self._space is _LINE[0] and "\n" in self.text[self.pos : end]):
            self._scan_from = self._dropped + len(self.text)
            return False
        self.pos = end
        return True

    def skip_string(self) -> None:
        """Move past the string whose opening quote is at ``pos``.

        Raises:
            JsonSyntaxError: The string is broken or never ends.
        """
        self.pos += 1
        while True:
            self.pos = match_end(_STRING, self.text, self.pos)
            rest = len(self.text) - self.pos
            if rest and self.text[self.pos] == '"':
                self.pos += 1
                return
            if rest >= _LONGEST_ESCAPE or not self.more():
                raise JsonSyntaxError

    def skip_digits(self) -> None:
        """Move past one digit or more.

        Raises:
            JsonSyntaxError: There is no digit.
        """
        if not "0" <= self.char() <= "9":
            raise JsonSyntaxError
        while True:
            self.pos = match_end(_DIGITS, self.text, self.pos)
            if self.pos < len(self.text) or not self.more():
                return

    def skip_word(self, words: tuple[str, ...]) -> None:
        """Move past one of ``words``.

        Raises:
            JsonSyntaxError: None of them is there.
        """
        while len(self.text) - self.pos <= _LONGEST_LITERAL and self.more():
            pass
        for word in words:
            if self.text.startswith(word, self.pos):
                self.pos += len(word)
                return
        raise JsonSyntaxError


def _skip_number(window: TextWindow, constants: bool) -> None:
    if window.char() == "-":
        window.pos += 1
        if constants and window.char() == "I":
            window.skip_word(("Infinity",))
            return
    if window.char() == "0":
        window.pos += 1
    else:
        window.skip_digits()
    if window.char() == ".":
        window.pos += 1
        window.skip_digits()
    if window.char() in ("e", "E"):
        window.pos += 1
        if window.char() in ("+", "-"):
            window.pos += 1
        window.skip_digits()


def skip_name(window: TextWindow, names: OpenNames | None) -> str | None:
    """Move past the name of a member and its colon.

    Args:
        window: Positioned before the name.
        names: Where to note it; ``None`` does not decode it.

    Returns:
        The name, or ``None`` without ``names``.

    Raises:
        JsonSyntaxError: There is no name, or no colon after it.
        NameTooLongError: A name alone is over the limit of ``names``.
        OSError: The names could not be kept on disk.
    """
    if window.peek() != '"':
        raise JsonSyntaxError
    name = None if names is None else _whole_string(window, names.limit)
    window.skip_string()
    window.expect(":")
    if names is not None:
        names.add(name)
    return name


def _whole_string(window: TextWindow, limit: int) -> str | None:
    """Decode the string at the window.

    Returns:
        The string; ``None`` when it is broken or takes more than ``limit`` bytes in the file.
    """
    while True:
        start = window.pos + 1
        # The error is the ``json`` module's and holds the text, so it ends here.
        with suppress(ValueError):
            name, end = _scan_name(window.text, start, True)
            # At most four bytes a character, so most names need no encoding to be measured.
            if (end - start) * 4 <= limit:
                return name
            size = len(window.text[start : end - 1].encode("utf-8"))
            return name if size <= limit else None
        if len(window.text) - start > limit or not window.more():
            return None


def _skip_scalar(window: TextWindow, first: str, constants: bool) -> None:
    if first == '"':
        window.skip_string()
    elif first and first in "-0123456789":
        _skip_number(window, constants)
    else:
        window.skip_word(("true", "false", "null", *(("NaN", "Infinity") if constants else ())))


def _close(window: TextWindow, stack: bytearray, names: OpenNames | None) -> bool:
    """Move past closing brackets up to the next value; return whether one follows."""
    while stack:
        following = window.peek()
        if following == ",":
            window.pos += 1
            if stack[-1]:
                skip_name(window, names)
            else:
                window.skip_run()
            return True
        if following != ("}" if stack[-1] else "]"):
            raise JsonSyntaxError
        window.pos += 1
        if stack.pop() and names is not None:
            names.leave()
    return False


def skip_value(
    window: TextWindow, names: OpenNames | None = None, *, constants: bool = False
) -> None:
    """Move past one JSON value, checking only its grammar.

    Args:
        window: Positioned before the value; ends right after it.
        names: Notes a name that an object inside the value repeats; ``None`` does not look.
        constants: Accept ``NaN``, ``Infinity`` and ``-Infinity``, for a value that is refused
            under a code of its own.

    Raises:
        JsonSyntaxError: The value is not JSON, or nests deeper than anything readable.
        NotUtf8Error: The bytes are not UTF-8.
        NameTooLongError: A name alone is over the limit of ``names``.
        OSError: The names could not be kept on disk.
    """
    stack = bytearray()  # one byte per open container: 1 for an object, 0 for an array
    following = True
    while following:
        first = window.peek()
        if first not in ("[", "{"):
            _skip_scalar(window, first, constants)
        elif not window.skip_container(names):
            window.pos += 1
            is_object = first == "{"
            if window.peek() == ("}" if is_object else "]"):
                window.pos += 1
            else:
                if len(stack) >= _MAX_SKIPPED_NESTING:
                    raise JsonSyntaxError
                stack.append(is_object)
                if is_object:
                    if names is not None:
                        names.enter()
                    skip_name(window, names)
                continue
        following = _close(window, stack, names)
