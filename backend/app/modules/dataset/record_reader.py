"""Reading the records of one source file, one at a time and in constant memory.

``iter_records`` follows the browser's rules (``reading_rules``) without holding the file: the
whole file is one JSON document, or failing that one JSON value per line, and the records are
the objects of the list at the given place. Each record keeps the exact text of its columns,
so what is stored later is the file's own text and never a re-written number or character.

Everything that goes wrong is a code, and at most a row number. No exception carries file
content, a column name or the ``json`` module's own error, whose ``doc`` is the whole text;
the errors are raised outside the ``except`` blocks so that they have no ``__context__``.
"""

import re
from collections.abc import Generator, Iterator, Sequence
from dataclasses import dataclass, field
from typing import BinaryIO, Literal

from app.modules.dataset.file_form import is_read_by_line, open_text
from app.modules.dataset.json_names import NameTooLongError, OpenNames
from app.modules.dataset.json_object import (
    RefusedObjectError,
    nesting,
    read_flat_object,
    read_object,
)
from app.modules.dataset.json_window import (
    JsonSyntaxError,
    NotUtf8Error,
    TextWindow,
    match_end,
    skip_name,
    skip_value,
)
from app.modules.dataset.reading_rules import (
    JS_WHITESPACE,
    MAX_COLUMN_NAME_LENGTH,
    MAX_COLUMNS,
    MAX_NESTING,
    MAX_RECORD_BYTES,
    MAX_RECORDS,
)

__all__ = [
    "DatasetFileError",
    "FileErrorCode",
    "ReadLimits",
    "RecordBudget",
    "RecordProblem",
    "RecordProblemCode",
    "SourceRecord",
    "iter_records",
]

type FileErrorCode = Literal[
    "not_utf8",
    "invalid_json",
    "record_source_missing",
    "duplicate_field",
    "too_many_columns",
    "column_name_too_long",
    "too_many_records",
]
type RecordProblemCode = Literal[
    "duplicate_field", "unsupported_number", "too_deep", "record_too_large"
]

_OTHER_SPACES = frozenset(JS_WHITESPACE) - frozenset(" \t\n\r")
_BLANKS_IN_LINE = re.compile(f"[{JS_WHITESPACE.replace('\n', '')}]*+")


class DatasetFileError(Exception):
    """The file cannot be read any further.

    Attributes:
        code: Why.
        row_no: The row it stopped at, only for a broken line of a file read by line.
    """

    def __init__(self, code: FileErrorCode, row_no: int | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.row_no = row_no


class RecordBudget:
    """How many records may still be read; one budget is shared by all files of an import."""

    def __init__(self, maximum: int = MAX_RECORDS) -> None:
        self._left = maximum

    def take(self) -> None:
        """Count one record.

        Raises:
            DatasetFileError: ``too_many_records``; nothing more is to be read.
        """
        if self._left <= 0:
            raise DatasetFileError("too_many_records")
        self._left -= 1


@dataclass(frozen=True)
class ReadLimits:
    """What a file is held to; the defaults are the platform's limits.

    Attributes:
        budget: The records all files of the import may have together.
        window: How many bytes to read at a time.
    """

    budget: RecordBudget = field(default_factory=RecordBudget)
    max_record_bytes: int = MAX_RECORD_BYTES
    max_columns: int = MAX_COLUMNS
    max_column_name_length: int = MAX_COLUMN_NAME_LENGTH
    max_nesting: int = MAX_NESTING
    window: int = 256 * 1024


class SourceRecord:
    """One record of the file; its ``repr`` shows the row number and nothing else.

    Attributes:
        row_no: Its position in the record list, from 1; skipped items count.
        names: The column names in file order; the same list as the record before when they
            are equal, so a caller can prepare once for many records.
        values: The decoded value of each column.
        members: The file's own text of each column, name and value: ``"id": 1``.
    """

    __slots__ = ("members", "names", "row_no", "values")

    def __init__(
        self, row_no: int, names: list[str], values: list[object], members: list[str]
    ) -> None:
        self.row_no = row_no
        self.names = names
        self.values = values
        self.members = members

    def __repr__(self) -> str:
        """Return the row number only: the rest is file content."""
        return f"SourceRecord(row_no={self.row_no})"


@dataclass(frozen=True)
class RecordProblem:
    """One record the platform cannot store; reading goes on after it."""

    row_no: int
    code: RecordProblemCode


class _FileReader:
    """The state of reading one file; ``read`` runs once."""

    def __init__(self, window: TextWindow, limits: ReadLimits, columns: dict[str, None]) -> None:
        self._window = window
        self._limits = limits
        self._columns = columns
        self._names: list[str] | None = None
        self._by_line = False
        self._flat = True
        """The record before had no array and no object in it, so the next may have none."""
        self._line = 0
        self._outside = OpenNames(limits.max_record_bytes)

    def read(
        self, source: Sequence[str | int], by_line: bool
    ) -> Iterator[SourceRecord | RecordProblem]:
        self._by_line = by_line
        code: FileErrorCode | None = None
        try:
            if not by_line:
                yield from self._document(source)
                if self._window.peek():
                    code = "invalid_json"
            elif source:
                yield from self._line_as_document(source)
            else:
                yield from self._record_lines()
        except JsonSyntaxError:
            code = "invalid_json"
        except NotUtf8Error:
            code = "not_utf8"
        except NameTooLongError:
            code = "column_name_too_long"
        if code is None and self._outside.finish():
            code = "duplicate_field"
        if code is not None:
            row_no = self._line if code == "invalid_json" and not source else 0
            raise DatasetFileError(code, row_no or None)

    def close(self) -> None:
        """Delete the names outside the records that were kept on disk."""
        self._outside.close()

    def _record_lines(self) -> Iterator[SourceRecord | RecordProblem]:
        """Read every line as one item of the record list."""
        while first := self._start_line():
            item = self._item(first, self._line)
            self._end_line()
            if item is not None:
                yield item
        if not self._line:
            raise JsonSyntaxError

    def _line_as_document(
        self, source: Sequence[str | int]
    ) -> Iterator[SourceRecord | RecordProblem]:
        """Read the records inside the line that ``source`` starts with."""
        wanted = source[0] + 1 if isinstance(source[0], int) else 0
        while self._start_line():
            if self._line == wanted:
                yield from self._document(source[1:])
            else:
                self._skip()
            self._end_line()
        if not 0 < wanted <= self._line:
            raise DatasetFileError("record_source_missing")

    def _start_line(self) -> str:
        """Move to the next line with content; return its first character, ``""`` at the end."""
        window = self._window
        window.one_line()
        while (first := window.peek()) == "\n" or first in _OTHER_SPACES:
            if first == "\n":
                window.pos += 1
            elif not self._skip_other_spaces():
                self._line += 1
                raise JsonSyntaxError
        self._line += bool(first)
        return first

    def _end_line(self) -> None:
        if self._window.peek() not in ("\n", ""):
            raise JsonSyntaxError

    def _skip_other_spaces(self) -> bool:
        """Move past everything JavaScript trims in this line; return whether nothing is left."""
        window = self._window
        while True:
            window.pos = match_end(_BLANKS_IN_LINE, window.text, window.pos)
            if window.pos < len(window.text) or not window.more():
                return window.char() in ("\n", "")

    def _skip(self) -> None:
        """Move past a value outside the records."""
        skip_value(self._window, self._outside)

    def _document(self, source: Sequence[str | int]) -> Iterator[SourceRecord | RecordProblem]:
        """Read the records at ``source`` in the value at the window, then the rest of it."""
        for step in source:
            if not (self._enter_key(step) if isinstance(step, str) else self._enter(step)):
                raise DatasetFileError("record_source_missing")
        if self._window.peek() != "[":
            self._skip()
            raise DatasetFileError("record_source_missing")
        yield from self._records()
        for step in reversed(source):
            self._leave(step)

    def _enter(self, position: int) -> bool:
        """Move to the value at ``position`` of the array; return whether there is one."""
        window = self._window
        if window.peek() != "[":
            self._skip()
            return False
        window.pos += 1
        if window.peek() == "]":
            return False
        for _ in range(position):
            self._skip()
            if window.peek() == "]":
                return False
            window.expect(",")
        return position >= 0

    def _enter_key(self, key: str) -> bool:
        """Move to the value of ``key`` of the object; return whether there is one."""
        window = self._window
        if window.peek() != "{":
            self._skip()
            return False
        window.pos += 1
        if window.peek() == "}":
            return False
        self._outside.enter()
        while skip_name(window, self._outside) != key:
            self._skip()
            if window.peek() == "}":
                return False
            window.expect(",")
        return True

    def _leave(self, step: str | int) -> None:
        """Move past the rest of an entered container."""
        window = self._window
        while window.peek() == ",":
            window.pos += 1
            if isinstance(step, str):
                skip_name(window, self._outside)
            self._skip()
        window.expect("}" if isinstance(step, str) else "]")
        if isinstance(step, str):
            self._outside.leave()

    def _records(self) -> Iterator[SourceRecord | RecordProblem]:
        """Read the array at the window, one item at a time."""
        window = self._window
        window.pos += 1
        if window.peek() == "]":
            window.pos += 1
            return
        position = 0
        following = ","
        while following == ",":
            first = window.peek()
            if first != "{":
                position += window.skip_run()
                first = window.peek()
            position += 1
            item = self._item(first, position)
            following = window.peek()
            if following not in (",", "]"):
                raise JsonSyntaxError
            window.pos += 1
            if item is not None:
                yield item

    def _item(self, first: str, position: int) -> SourceRecord | RecordProblem | None:
        """Read one item of the record list; ``None`` when it is not an object."""
        if first != "{":
            self._skip()
            return None
        self._limits.budget.take()
        window = self._window
        refused: RecordProblemCode | None = None
        while True:
            text, start = window.text, window.pos
            try:
                found = read_flat_object(text, start) if self._flat else None
                (names, values, members), end = found or read_object(text, start)
            except RefusedObjectError as error:
                refused = error.code
            except RecursionError:
                refused = "too_deep"
            except (IndexError, StopIteration, ValueError):
                # Cut off by the window, too large for it, or not JSON.
                if len(text) - start <= self._limits.max_record_bytes and window.more():
                    continue
                refused = "record_too_large"
            break
        if refused is not None:
            return self._refuse(position, refused)
        if self._by_line and "\n" in text[start:end]:
            raise JsonSyntaxError
        window.pos = end
        if refused := self._outside_limits(text, start, end) or self._register(names):
            return RecordProblem(position, refused)
        return SourceRecord(position, self._names or names, values, members)

    def _refuse(self, position: int, code: RecordProblemCode) -> RecordProblem:
        """Move past a record that could not be read, which must still be JSON."""
        start = self._window.byte_offset()
        skip_value(self._window, constants=True)
        if self._window.byte_offset() - start > self._limits.max_record_bytes:
            code = "record_too_large"
        return RecordProblem(position, code)

    def _outside_limits(self, text: str, start: int, end: int) -> RecordProblemCode | None:
        limits = self._limits
        # At most four bytes a character, so most records need no encoding to be measured.
        if (end - start) * 4 > limits.max_record_bytes:
            if len(text[start:end].encode("utf-8")) > limits.max_record_bytes:
                return "record_too_large"
        brackets = text.count("[", start, end) + text.count("{", start, end)
        self._flat = brackets == 1
        if brackets > limits.max_nesting and nesting(text[start:end]) > limits.max_nesting:
            return "too_deep"
        return None

    def _register(self, names: list[str]) -> RecordProblemCode | None:
        """Add the record's columns to the file's; most records repeat the one before."""
        if names == self._names:
            return None
        if len(set(names)) != len(names):
            return "duplicate_field"
        self._names = names
        for name in names:
            if name in self._columns:
                continue
            if len(name) > self._limits.max_column_name_length:
                raise DatasetFileError("column_name_too_long")
            if len(self._columns) >= self._limits.max_columns:
                raise DatasetFileError("too_many_columns")
            self._columns[name] = None
        return None


def iter_records(
    stream: BinaryIO,
    source: Sequence[str | int],
    limits: ReadLimits | None = None,
    columns: dict[str, None] | None = None,
) -> Generator[SourceRecord | RecordProblem, None, None]:
    """Read the records of one source file in file order.

    Close the generator when it is not read to its end: many names outside the records wait
    in an unnamed temporary file.

    Args:
        stream: The file, seekable; it is read from the start, twice at most, and not closed.
        source: The keys and list positions from the root to the record list.
        limits: The limits; pass one ``budget`` to every file of an import.
        columns: Filled with the file's columns in first-seen order while reading.

    Yields:
        Each record, or the problem of a record that cannot be stored. An item that is not an
        object is skipped and still takes a row number.

    Raises:
        DatasetFileError: The file cannot be read, holds too much, or has no list at
            ``source``. Records already yielded are then to be thrown away.
        OSError: Reading the stream failed, or the temporary directory is full.
    """
    limits = limits or ReadLimits()
    try:
        by_line: bool | None = is_read_by_line(stream, limits.window)
    except NotUtf8Error:
        by_line = None
    if by_line is None:
        raise DatasetFileError("not_utf8")
    reader = _FileReader(
        open_text(stream, limits.window), limits, {} if columns is None else columns
    )
    try:
        yield from reader.read(source, by_line)
    finally:
        reader.close()
