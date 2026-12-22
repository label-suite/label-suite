"""Reading protected content, for registered background scoring only (ADR-006 D4).

Two rights are granted separately: ``answers`` (the ground truth and the declared split) and
``other_values`` (every other protected value and the restricted source references). No job
has either one yet; the job that needs one is added to ``SCORING_READ_GRANTS`` and, by name,
to the import contract that lets nobody else import this module.

The reader takes a worker session only. The session a request gets, a proxy and a subclass are
refused, so nothing that serves a user can use it (Hard Rule 6). What it returns prints its
identifier only and cannot be serialised, so a value cannot slip into a log line, a task
message or a response by accident.
"""

import json
import uuid
from collections.abc import Iterator, Mapping, Sequence
from types import MappingProxyType
from typing import Any, Literal, NoReturn

from sqlalchemy.orm import Session

from app.core.db import is_core_session
from app.modules.dataset.repository.private_items import ProtectedItemReader

__all__ = [
    "SCORING_READ_GRANTS",
    "ProtectedAnswer",
    "ProtectedValues",
    "ScoringReader",
    "ScoringRight",
    "SourceRef",
]

type ScoringRight = Literal["answers", "other_values"]

SCORING_READ_GRANTS: Mapping[str, frozenset[ScoringRight]] = MappingProxyType({})
"""The rights of each background job by its registered name; none has any."""


class _Protected:
    """A value holder that cannot change, prints its identifier only and is not serialisable."""

    __slots__ = ()

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError("protected content cannot be changed")

    def __reduce__(self) -> NoReturn:
        raise TypeError("protected content cannot be serialised")

    def __repr__(self) -> str:
        return f"{type(self).__name__}(…)"


def _fill(holder: _Protected, **values: object) -> None:
    for name, value in values.items():
        object.__setattr__(holder, name, value)


class ProtectedAnswer(_Protected):
    """The ground truth of one item.

    Attributes:
        item_id: The item.
        split: The split its source declares, or ``None``.
        answer: The answer columns with their values, or ``None`` when none was given.
    """

    __slots__ = ("answer", "item_id", "split")
    item_id: uuid.UUID
    split: str | None
    answer: Mapping[str, Any] | None

    def __init__(
        self, item_id: uuid.UUID, split: str | None, answer: Mapping[str, Any] | None
    ) -> None:
        _fill(self, item_id=item_id, split=split, answer=answer)


class ProtectedValues(_Protected):
    """The other protected values of one item; ``values`` is ``None`` when it has none."""

    __slots__ = ("item_id", "values")
    item_id: uuid.UUID
    values: Mapping[str, Any] | None

    def __init__(self, item_id: uuid.UUID, values: Mapping[str, Any] | None) -> None:
        _fill(self, item_id=item_id, values=values)


class SourceRef(_Protected):
    """Where the source file of one batch is stored."""

    __slots__ = ("batch_id", "source_ordinal", "source_ref")
    batch_id: uuid.UUID
    source_ordinal: int
    source_ref: str

    def __init__(self, batch_id: uuid.UUID, source_ordinal: int, source_ref: str) -> None:
        _fill(self, batch_id=batch_id, source_ordinal=source_ordinal, source_ref=source_ref)


def _decoded(text: str | None) -> Mapping[str, Any] | None:
    return None if text is None else json.loads(text)


class ScoringReader:
    """Reads protected content for one background job.

    Args:
        db: The job's worker session.
        reader: The job's registered name.
        grants: The rights by name; only a test passes its own.

    Raises:
        PermissionError: ``db`` is not exactly a worker session, or the job has no right.
    """

    def __init__(
        self,
        db: Session,
        reader: str,
        grants: Mapping[str, frozenset[ScoringRight]] = SCORING_READ_GRANTS,
    ) -> None:
        # An ``AsyncSession`` wraps a plain ``Session``, which only its async engine tells apart.
        if not is_core_session(db, "worker") or db.get_bind().dialect.is_async:
            raise PermissionError("protected dataset content needs a worker session")
        self._rights = grants.get(reader, frozenset())
        if not self._rights:
            raise PermissionError("this reader has no right to protected dataset content")
        self._items = ProtectedItemReader(db)

    def answers(self, item_ids: Sequence[uuid.UUID]) -> Iterator[ProtectedAnswer]:
        """Read the split and the answer of the given items, a bounded number at a time.

        Raises:
            PermissionError: The job lacks ``answers``; raised by the call itself.
        """
        self._require("answers")
        return (
            ProtectedAnswer(item_id, split, _decoded(answer))
            for item_id, split, answer in self._items.answers(item_ids)
        )

    def other_values(self, item_ids: Sequence[uuid.UUID]) -> Iterator[ProtectedValues]:
        """Read the other protected values of the given items, a bounded number at a time.

        Raises:
            PermissionError: The job lacks ``other_values``; raised by the call itself.
        """
        self._require("other_values")
        return (
            ProtectedValues(item_id, _decoded(values))
            for item_id, values in self._items.other_values(item_ids)
        )

    def source_refs(self, version_id: uuid.UUID) -> list[SourceRef]:
        """Return where the source files of a version are stored, in source order.

        Raises:
            PermissionError: The job lacks ``other_values``.
        """
        self._require("other_values")
        return [SourceRef(*row) for row in self._items.source_refs(version_id)]

    def _require(self, right: ScoringRight) -> None:
        if right not in self._rights:
            raise PermissionError("this reader has no right to this protected dataset content")
