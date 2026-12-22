"""The split records of one file, kept on disk between reading and writing them.

A file is read and checked completely before the transaction starts, and its records do not
fit in memory, so they wait here. They include answers: the file is unnamed from the start,
nobody else can open it, and it is gone when it is closed or the process ends. A named
temporary file must not replace it.
"""

import struct
import tempfile
from collections.abc import Iterator
from types import TracebackType
from typing import Self, cast

from app.modules.dataset.classification import ItemParts
from app.modules.dataset.value_sets import DeclaredSplit

__all__ = ["RowSpool"]

_HEADER = struct.Struct("<q4i?")
"""The row number, the length of each text (-1 for ``None``) and ``missing_answer``."""
_BUFFER_BYTES = 1024 * 1024


class RowSpool:
    """An unnamed file of ``ItemParts``; add every row first, then read them in batches.

    Use it as a context manager. Every method does blocking file I/O.

    Raises:
        OSError: The temporary directory cannot take the file or a row.
    """

    def __init__(self) -> None:
        self._file = tempfile.TemporaryFile(buffering=_BUFFER_BYTES)  # noqa: SIM115

    def __enter__(self) -> Self:
        """Return the spool itself."""
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Close the file, which deletes it."""
        self.close()

    @property
    def closed(self) -> bool:
        """Whether the file is gone."""
        return self._file.closed

    def close(self) -> None:
        """Close the file, which deletes it; closing again does nothing."""
        self._file.close()

    def add(self, parts: ItemParts) -> None:
        """Append one row."""
        texts = [
            None if text is None else text.encode("utf-8")
            for text in (parts.public, parts.split, parts.answer, parts.other)
        ]
        lengths = [-1 if text is None else len(text) for text in texts]
        self._file.write(_HEADER.pack(parts.row_no, *lengths, parts.missing_answer))
        self._file.writelines(text for text in texts if text)

    def batches(self, max_rows: int, max_bytes: int) -> Iterator[list[ItemParts]]:
        """Read every row from the start, in the order they were added.

        Args:
            max_rows: The most rows of a batch.
            max_bytes: The most text of a batch, unless one row alone is larger.

        Yields:
            Each batch, never an empty one.
        """
        self._file.seek(0)
        batch: list[ItemParts] = []
        held = 0
        while header := self._file.read(_HEADER.size):
            row_no, *lengths, missing_answer = _HEADER.unpack(header)
            size = sum(length for length in lengths if length > 0)
            if batch and (len(batch) >= max_rows or held + size > max_bytes):
                yield batch
                batch, held = [], 0
            public, split, answer, other = (
                None if length < 0 else self._file.read(length).decode("utf-8")
                for length in lengths
            )
            batch.append(
                ItemParts(
                    row_no,
                    public or "",
                    cast(DeclaredSplit | None, split),
                    answer,
                    other,
                    missing_answer,
                )
            )
            held += size
        if batch:
            yield batch
