"""The mark that says which version of an answer a browser has seen (annotation-submission B5).

It names the slot, the record and the version. A version alone is not enough: after a task went
back to draft, or an item was handed out again, another record begins at version 1, and an old tab
would overwrite it. To the browser it is a text it sends back as it got it.
"""

import hashlib
import re
import uuid
from dataclasses import dataclass

__all__ = [
    "REVISION_MAX_LENGTH",
    "AnswerRevision",
    "RevisionError",
    "decode",
    "encode",
    "review_revision",
]

REVISION_MAX_LENGTH = 128
"""The most characters of a revision."""

_NO_RECORD = "-"
_WRITTEN = re.compile(r"([0-9a-f]{32}):(?:(-):0|([0-9a-f]{32}):([1-9][0-9]{0,9}))")


class RevisionError(ValueError):
    """The text is no revision; the message does not repeat it."""

    def __init__(self) -> None:
        super().__init__("not a revision of an answer")


@dataclass(frozen=True, slots=True)
class AnswerRevision:
    """What a revision names.

    Attributes:
        assignment_id: The slot.
        record_id: The slot's record; ``None`` before there is one.
        version: The record's version; 0 before there is one.
    """

    assignment_id: uuid.UUID
    record_id: uuid.UUID | None
    version: int


def encode(assignment_id: uuid.UUID, record_id: uuid.UUID | None, version: int) -> str:
    """Return the revision of a slot's answer; without a record ``version`` is 0."""
    record = _NO_RECORD if record_id is None else record_id.hex
    return f"{assignment_id.hex}:{record}:{version}"


def decode(revision: str) -> AnswerRevision:
    """Return what a revision names; it may be out of date or belong to somebody else.

    Raises:
        RevisionError: It is not written as ``encode`` writes one.
    """
    written = _WRITTEN.fullmatch(revision)
    if written is None:
        raise RevisionError
    slot, none, record, version = written.groups()
    if none is not None:
        return AnswerRevision(uuid.UUID(slot), None, 0)
    return AnswerRevision(uuid.UUID(slot), uuid.UUID(record), int(version))


def review_revision(assignment_id: uuid.UUID, record_id: uuid.UUID, version: int) -> str:
    """Return the mark that tells a reviewer which version of a submitted answer he sees.

    It only says whether two are the same. ``encode`` would tell how often the annotator saved;
    of this nobody can count back, because the record's identifier is never given to a reviewer.
    """
    return hashlib.sha256(encode(assignment_id, record_id, version).encode()).hexdigest()
