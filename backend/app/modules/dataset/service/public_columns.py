"""Whether a column may identify the records of a version (spec 04-01 Q45, 05-03 Q29).

A list shows every item by the same kind of label, decided once for the whole version: a list
with two kinds would say which file an item came from. The answer is one yes or no. It never
says which file or record decided it, and no column name goes into an error, a ``repr`` or a
log (Hard Rule 6).
"""

import re
import uuid
from collections import OrderedDict

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import PublicColumnRepository, PublicContentRepository

__all__ = ["ANSWERS", "MAX_ANSWERS", "RememberedAnswers", "is_public_in_every_record"]

MAX_ANSWERS = 1024
"""How many answers one process remembers."""

_NOT_STORABLE = re.compile("[\x00\ud800-\udfff]")


class RememberedAnswers:
    """The answers of the versions asked for last; the one used longest ago goes first.

    Args:
        limit: The most answers it holds.
    """

    def __init__(self, limit: int) -> None:
        self._limit = limit
        self._answers: OrderedDict[tuple[uuid.UUID, str], bool] = OrderedDict()

    def __len__(self) -> int:
        """Return how many answers it holds."""
        return len(self._answers)

    def get(self, key: tuple[uuid.UUID, str]) -> bool | None:
        """Return the answer for a version and a column, or ``None`` when it is not known."""
        if key in self._answers:
            self._answers.move_to_end(key)
        return self._answers.get(key)

    def keep(self, key: tuple[uuid.UUID, str], answer: bool) -> None:
        """Remember an answer that can never change."""
        self._answers[key] = answer
        self._answers.move_to_end(key)
        if len(self._answers) > self._limit:
            self._answers.popitem(last=False)

    def clear(self) -> None:
        """Forget everything, like a new process."""
        self._answers.clear()


ANSWERS = RememberedAnswers(MAX_ANSWERS)
"""What this process knows of sealed versions. Triggers refuse every change of one and its
identifier is never used again, so an answer cannot become wrong, in this process or another."""


async def is_public_in_every_record(db: AsyncSession, version_id: uuid.UUID, column: str) -> bool:
    """Return whether every file has the column as a public one and every record fills it.

    Text that is not blank, a number and a boolean are values; ``null``, an array and an object
    are not, because they cannot be a label. A file without records does not count, and a
    version without any record has no such column.

    Args:
        db: The caller's session; only read.
        version_id: The version. A sealed one is looked through once per process and column.
        column: The column's name.

    Raises:
        LookupError: There is no such version; a programming error.
        ValueError: No database can be asked for such a name; a programming error.
        RuntimeError: A stored classification cannot be read.
        sqlalchemy.exc.SQLAlchemyError: The read failed; nothing is remembered.
    """
    known = ANSWERS.get((version_id, column))
    if known is not None:
        return known
    if _NOT_STORABLE.search(column):
        raise ValueError("a column's name must be text every database can take")
    repository = PublicColumnRepository(db)
    sealed = await repository.is_sealed(version_id)
    if sealed is None:
        raise LookupError("there is no such dataset version")
    files = await PublicContentRepository(db).batches(version_id)
    answer = (
        bool(files)
        and all(column in file.public for file in files)
        and await repository.is_filled_everywhere(version_id, column)
    )
    if sealed:
        ANSWERS.keep((version_id, column), answer)
    return answer
