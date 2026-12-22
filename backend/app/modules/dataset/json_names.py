"""Finding a repeated name in the objects of a file that are not records.

Whatever is outside the records is not kept, but a name that comes twice in one object means
that a value was lost without a word (spec 03-02 Q45), so it is noticed at every level. The
names of the objects open at one time are held together to the size of one record: however
large the content outside the records is, it takes no more memory than a record may.
"""

__all__ = ["OpenNames", "TooManyNamesError"]

_NAME_COST = 4
"""What a name takes in the file besides its text: two quotes, a colon and a comma."""


class TooManyNamesError(Exception):
    """The open objects have more names than one record could; carries nothing about them."""


class OpenNames:
    """The names seen so far in each object that is open at the reader's position.

    Attributes:
        repeated: Whether any object had the same name twice.

    Args:
        limit: How many characters the names may take together, counted as they are written.
    """

    def __init__(self, limit: int) -> None:
        self.repeated = False
        self.limit = limit
        self._left = limit
        self._open: list[set[str] | None] = []

    def enter(self) -> None:
        """Start an object; its set is only made for its first name."""
        self._open.append(None)

    def add(self, name: str | None) -> None:
        """Note the next name of the innermost object.

        Args:
            name: The decoded name, or ``None`` for one that is longer than ``limit``.

        Raises:
            TooManyNamesError: The names of the open objects take more than ``limit``.
        """
        if name is None:
            raise TooManyNamesError
        names = self._open[-1]
        if names is None:
            names = self._open[-1] = set()
        if name in names:
            self.repeated = True
            return
        self._left -= len(name) + _NAME_COST
        if self._left < 0:
            raise TooManyNamesError
        names.add(name)

    def leave(self) -> None:
        """End the innermost object and forget its names."""
        names = self._open.pop()
        if names:
            self._left += sum(map(len, names)) + _NAME_COST * len(names)
