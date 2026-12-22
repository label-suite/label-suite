"""Finding a repeated name in the objects of a file that are not records.

Whatever is outside the records is not kept, but a name that comes twice in one object means
that a value was lost without a word (spec 03-02 Q45), so it is noticed at every level. How
many names there are has no limit. The names of the objects open at one time are held together
to a budget; past it they move to an unnamed file, so the memory in use stays the same.
"""

import json
import struct
import tempfile
from array import array
from collections.abc import Iterator

__all__ = ["NameTooLongError", "OpenNames"]

_NAME_COST = 4
"""What a name takes in the file besides its text: two quotes, a colon and a comma."""
_PARTS = 256
"""How many parts the names on disk are divided into; one part at a time is held to be compared."""
_HEADER = struct.Struct("<qq")
"""Where the part's piece before this one starts, or -1, and how many bytes follow."""


class NameTooLongError(Exception):
    """One name alone is longer than ``limit``; carries nothing about it."""


class _NamesOnDisk:
    """Names that did not fit in memory, compared once at the end.

    A name always goes to the part its hash says, so the same name of the same object can only
    be in one part. A part is a chain of pieces, each pointing to the one before. The file is
    unnamed from the start, because the names may be protected content.
    """

    def __init__(self) -> None:
        self._file = tempfile.TemporaryFile()  # noqa: SIM115
        self._last = [-1] * _PARTS

    def add(self, keys: Iterator[str]) -> None:
        """Append one piece to each part that ``keys`` has names for."""
        parts: list[list[str]] = [[] for _ in range(_PARTS)]
        for key in keys:
            parts[hash(key) % _PARTS].append(key)
        for number, part in enumerate(parts):
            if part:
                # A name may hold any character, a lone surrogate too.
                piece = json.dumps(part, ensure_ascii=False).encode("utf-8", "surrogatepass")
                start = self._file.tell()
                self._file.write(_HEADER.pack(self._last[number], len(piece)))
                self._file.write(piece)
                self._last[number] = start

    def any_repeated(self) -> bool:
        """Return whether a name was added twice; nothing can be added afterwards."""
        return any(self._repeats(last) for last in self._last)

    def _repeats(self, position: int) -> bool:
        seen: set[str] = set()
        while position >= 0:
            self._file.seek(position)
            position, size = _HEADER.unpack(self._file.read(_HEADER.size))
            keys: list[str] = json.loads(self._file.read(size).decode("utf-8", "surrogatepass"))
            expected = len(seen) + len(keys)
            seen.update(keys)
            if len(seen) != expected:
                return True
        return False

    def close(self) -> None:
        """Close the file, which deletes it."""
        self._file.close()


class OpenNames:
    """The names seen so far in each object that is open at the reader's position.

    ``close`` it in the end. Adding and comparing names may do blocking file I/O.

    Attributes:
        repeated: Whether some object is known to have the same name twice.
        limit: The most bytes one name may take in the file.

    Args:
        limit: That, and how many characters the names may take together in memory.
    """

    def __init__(self, limit: int) -> None:
        self.repeated = False
        self.limit = limit
        self._left = limit
        self._open: list[set[str] | None] = []
        self._numbers = array("q")
        """The number of each open object, which tells its names on disk from another's."""
        self._on_disk = bytearray()
        """For each open object, 1 when it has names on disk."""
        self._entered = 0
        self._disk: _NamesOnDisk | None = None

    def enter(self) -> None:
        """Start an object; its set is only made for its first name."""
        self._open.append(None)
        self._numbers.append(self._entered)
        self._on_disk.append(0)
        self._entered += 1

    def add(self, name: str | None) -> None:
        """Note the next name of the innermost object.

        Args:
            name: The decoded name, or ``None`` for one that takes more than ``limit``.

        Raises:
            NameTooLongError: ``name`` is ``None``.
            OSError: The temporary directory cannot take the names.
        """
        if name is None:
            raise NameTooLongError
        if self.repeated:
            return
        names = self._open[-1]
        if names is None:
            names = self._open[-1] = set()
        if name in names:
            self.repeated = True
            return
        names.add(name)
        self._left -= len(name) + _NAME_COST
        if self._left < 0:
            self._move_to_disk()

    def _move_to_disk(self) -> None:
        if self._disk is None:
            self._disk = _NamesOnDisk()
        self._disk.add(
            f"{number}:{name}"
            for number, names in zip(self._numbers, self._open, strict=True)
            for name in names or ()
        )
        for position, names in enumerate(self._open):
            if names:
                self._on_disk[position] = 1
                self._open[position] = None
        self._left = self.limit

    def leave(self) -> None:
        """End the innermost object and forget its names, unless some of them are on disk.

        Raises:
            OSError: The temporary directory cannot take the names.
        """
        names = self._open.pop()
        number = self._numbers.pop()
        on_disk = self._on_disk.pop()
        if names:
            if on_disk and self._disk is not None:
                self._disk.add(f"{number}:{name}" for name in names)
            self._left += sum(map(len, names)) + _NAME_COST * len(names)

    def finish(self) -> bool:
        """Compare what is on disk; return whether any object had the same name twice.

        Call it once every object is closed.

        Raises:
            OSError: The names could not be read back or written.
        """
        if not self.repeated and self._disk is not None:
            self.repeated = self._disk.any_repeated()
        return self.repeated

    def close(self) -> None:
        """Delete what is on disk; closing again does nothing."""
        if self._disk is not None:
            self._disk.close()
