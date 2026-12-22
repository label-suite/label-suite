"""Whether a source file is one JSON document or one JSON value per line.

The browser parses the whole text and, only when that fails, each line. The platform decides
the same without holding the text, by looking at no more than the first line with content and
at whether anything follows it.
"""

import re
from typing import BinaryIO

from app.modules.dataset.json_window import JsonSyntaxError, TextWindow, match_end, skip_value
from app.modules.dataset.reading_rules import JS_WHITESPACE

__all__ = ["is_read_by_line", "open_text"]

_OTHER_SPACES = re.compile(f"[{re.sub('[ \t\n\r]', '', JS_WHITESPACE)}]")
_BLANKS = re.compile(f"[{JS_WHITESPACE}]*+")
_CONTENT = re.compile(r"[^ \t\n\r]")
_BYTE_ORDER_MARKS = 2
"""How many leading marks the browser drops: the decoder one, the page's own code another."""


def open_text(stream: BinaryIO, size: int) -> TextWindow:
    """Return a window at the start of the file, after the byte order marks the browser drops."""
    stream.seek(0)
    window = TextWindow(stream, size)
    for _ in range(_BYTE_ORDER_MARKS):
        if window.char() == "\ufeff":
            window.pos += 1
    return window


def _skip_blanks(window: TextWindow) -> tuple[bool, bool]:
    """Move past everything JavaScript trims.

    Returns:
        Whether an earlier line, then whether the current one, held white space that JSON does
        not have.
    """
    earlier = current = False
    while True:
        end = match_end(_BLANKS, window.text, window.pos)
        lines = window.text[window.pos : end].rpartition("\n")
        if lines[1]:
            earlier = earlier or current or bool(_OTHER_SPACES.search(lines[0]))
            current = False
        current = current or bool(_OTHER_SPACES.search(lines[2]))
        window.pos = end
        if end < len(window.text) or not window.more():
            return earlier, current


def _content_after_line(window: TextWindow) -> bool:
    """Return whether anything but JSON white space comes after the current line."""
    while (end := window.text.find("\n", window.pos)) < 0:
        window.pos = len(window.text)
        if not window.more():
            return False
    window.pos = end
    while not _CONTENT.search(window.text, window.pos):
        window.pos = len(window.text)
        if not window.more():
            return False
    return True


def is_read_by_line(stream: BinaryIO, size: int) -> bool:
    """Return whether the file can only be one JSON value per line.

    The browser parses the whole text first. That fails for sure, and the lines may still
    succeed, when the first line with content is JSON by itself and more follows, or when a
    blank line before it holds white space that JSON does not have.

    Args:
        stream: The file, seekable; read from the start and left anywhere.
        size: How many bytes to read at a time.

    Raises:
        NotUtf8Error: The part that was read is not UTF-8.
    """
    window = open_text(stream, size)
    earlier, current = _skip_blanks(window)
    if earlier or current:
        return not current
    if not _content_after_line(window):
        return False
    window = open_text(stream, size)
    window.peek()
    window.one_line()
    try:
        skip_value(window, constants=True)
    except JsonSyntaxError:
        return False
    return window.peek() == "\n"
