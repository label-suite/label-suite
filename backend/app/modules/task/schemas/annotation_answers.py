"""An annotator's answer as it is sent and given back (change annotation-submission).

One output type's answer has the same form in both directions, ``AnnotationOutputData``. Its
``value`` is published as one of the five shapes and not looked at here: whether it has the right
one is told by ``answer_values.check_answer_payload`` together with everything else that is
wrong, and a stored answer is given back as it is. The shapes are those of the data table
dictionary (§``annotation_record``); a key without a value is left out and is never ``null``.

An annotator can reach every response, so ``test_annotation_answers_schemas.py`` holds the list of
its fields. None of them has the time of the work, the time of the first submission or the version,
and ``lock`` is one word that says nothing of a review but that one was sent (Hard Rule 6).
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, AwareDatetime, Field, PlainSerializer, WrapValidator

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.answer_revision import REVISION_MAX_LENGTH, decode
from app.modules.task.schemas.annotation_list import AnnotationItemStatus

__all__ = [
    "ANNOTATION_REQUEST_MAX_BYTES",
    "STARTED_AT_MIN",
    "AnnotationAnswerData",
    "AnnotationAnswerLock",
    "AnnotationOutputData",
    "AnnotationSubmissionData",
    "AnnotationWriteData",
    "AnnotationWriteRequest",
    "AnswerMark",
    "AnswerValue",
]

ANNOTATION_REQUEST_MAX_BYTES = 5 * 1024 * 1024
"""The largest body of a write: a record of 1 MiB grows up to five times as prefilled answers."""

STARTED_AT_MIN = datetime(1970, 1, 1, tzinfo=UTC)
"""The earliest beginning of work that is taken. Without a bound a time in year 1 could not be
converted to UTC."""


type AnnotationAnswerLock = Literal["finalized", "round_closed", "in_review"]
"""The first reason that holds: the unit of the official run is settled; the run is over; a review
was sent. A settled unit of a dry run is ``in_review`` too, and its annotator cannot tell."""


class AnswerMarkData(RequestModel):
    """A piece of the text, as a part of a relation.

    Attributes:
        text: Its words.
        label: Its entity type; absent when it is not known.
        start: Its first character, counted in Unicode code points; absent without a place.
        end: One past its last character; there exactly when ``start`` is.
        segment: Which text of a pair it is in, from 0; only for a pair and with a place.
        utterance: Which turn of a conversation it is in, from 1; only for a conversation, in
            which nothing can be marked yet.
    """

    text: Annotated[str, Field(min_length=1)]
    label: str = Field(default_factory=str)
    start: Annotated[int, Field(ge=0)] = Field(default_factory=int)
    end: Annotated[int, Field(ge=1)] = Field(default_factory=int)
    segment: Annotated[int, Field(ge=0)] = Field(default_factory=int)
    utterance: Annotated[int, Field(ge=1)] = Field(default_factory=int)


class AnswerSpanData(AnswerMarkData):
    """A marked piece of the text that is an answer of its own.

    Attributes:
        label: Its label or entity type.
    """

    label: str


class AnswerLabelsData(RequestModel):
    """The chosen labels, each as its path from the root."""

    paths: list[list[str]]


class AnswerScoreData(RequestModel):
    """The score of one dimension."""

    dimension: str
    value: float


class AnswerScoresData(RequestModel):
    """The scores that were given, at least one."""

    scores: Annotated[list[AnswerScoreData], Field(min_length=1)]


class AnswerSpansData(RequestModel):
    """The marked pieces of the text."""

    spans: list[AnswerSpanData]


class AnswerRelationData(RequestModel):
    """One relation; ``type`` is absent when none was chosen."""

    subject: AnswerMarkData
    relation: AnswerMarkData
    object: AnswerMarkData
    type: str = Field(default_factory=str)


class AnswerRelationsData(RequestModel):
    """The relations."""

    triples: list[AnswerRelationData]


class AnswerTextData(RequestModel):
    """A free text."""

    text: str


_Shape = (
    AnswerLabelsData | AnswerScoresData | AnswerSpansData | AnswerRelationsData | AnswerTextData
)


def _unseen(value: Any, _check: object) -> Any:
    return value


AnswerValue = Annotated[
    _Shape | None,
    WrapValidator(_unseen),
    # Without a declared return type the published schema stays the one of the shapes.
    PlainSerializer(lambda value: value),
]
"""One of the five shapes as published; as a value, whatever JSON it is."""

AnswerMark = Annotated[AnswerMarkData, WrapValidator(_unseen), PlainSerializer(lambda value: value)]
"""A piece of the text on its own, published and given back in the same way."""


class AnnotationOutputData(RequestModel):
    """The answer to one output type; all four keys are always there.

    Attributes:
        output_type: The ``key`` of an output type of the frame.
        value: The answer; ``null`` when it was bypassed or not begun.
        bypassed: Whether it is "unable to determine".
        bypass_reason: Why; an empty text when it was not bypassed.
    """

    output_type: str
    value: AnswerValue
    bypassed: Annotated[bool, Field(strict=True)]
    bypass_reason: str


def _readable(revision: str) -> str:
    decode(revision)
    return revision


class AnnotationWriteRequest(RequestModel):
    """An annotator's whole answer to one item, to be saved or submitted.

    Attributes:
        revision: The ``revision`` the item was read with, or the last write gave.
        started_at: When the item was opened, by the platform's clock; the same for every write
            until it is opened again.
        lead_time_ms: How long the page was visible since then; ``null`` when it was not
            measured. A number that cannot be right counts as not measured.
        outputs: One entry per output type of the frame, in its order.
    """

    revision: Annotated[str, Field(max_length=REVISION_MAX_LENGTH), AfterValidator(_readable)]
    started_at: Annotated[AwareDatetime, Field(ge=STARTED_AT_MIN, strict=True)]
    lead_time_ms: Annotated[int, Field(strict=True)] | None
    outputs: list[AnnotationOutputData]


class AnnotationWriteData(ResponseModel):
    """What is stored after a write; the same when the content was stored already.

    Attributes:
        status: Whether it is a draft or submitted.
        saved_at: When it was last written.
        revision: What to send with the next write.
    """

    status: Literal["saved", "submitted"]
    saved_at: Timestamp
    revision: str


class AnnotationSubmissionData(AnnotationWriteData):
    """What is stored after a submission, and where to go on.

    Attributes:
        next_item_id: The annotator's next item that is not submitted, going on from the start
            after the last; ``None`` when all are.
    """

    next_item_id: uuid.UUID | None


class AnnotationAnswerData(ResponseModel):
    """The annotator's own answer to an item.

    Attributes:
        revision: What to send with the next write; there is one before the first answer too.
        status: What the annotator has done with the item.
        saved_at: When the answer was last written; ``None`` before the first time.
        outputs: The answer as stored, in the settings' order; ``None`` before the first time.
        changeable_after_submission: Whether the annotator can change it once it is submitted.
            Only the annotator's own roles in the task decide.
        lock: Why the answer cannot be changed now, whoever its author is; ``None`` when it can.
            It is worked out for every read.
    """

    revision: str
    status: AnnotationItemStatus
    saved_at: Timestamp | None
    outputs: list[AnnotationOutputData] | None
    changeable_after_submission: bool
    lock: AnnotationAnswerLock | None
