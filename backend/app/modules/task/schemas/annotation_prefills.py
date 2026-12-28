"""Schemas of what a question's answers start with (spec 04-02 §預填; annotation-answering A4).

An annotator can reach all of it, so every field is listed on purpose and
``test_annotation_workspace_schemas.py`` holds the same list. The content is what the dataset
says in one fixed shape: whether a label exists or a position makes sense is judged on the page.
Nothing here names the column it comes from or says why something is missing (Hard Rule 6).
"""

from typing import Annotated, Literal

from pydantic import Field

from app.core.schemas import ResponseModel
from app.modules.task.schemas.creation_options import JsonNumber

__all__ = [
    "AnnotationWorkspacePrefillData",
    "EmptyPrefill",
    "LabelListPrefill",
    "LabelPathsPrefill",
    "LabelPrefill",
    "NumberMapPrefill",
    "NumberPrefill",
    "PrefillPartData",
    "PrefillPositionData",
    "PrefillScoreData",
    "PrefillSpanData",
    "PrefillTripleData",
    "PrefillValue",
    "SpansPrefill",
    "TriplesPrefill",
]


class PrefillPositionData(ResponseModel):
    """Where a piece of text is, as the dataset wrote it; it may be anywhere, also reversed.

    Attributes:
        segment: Which input it is in, from 0; ``None`` when the dataset does not say, and -1
            for something that is no index and so cannot exist.
        start: The character it starts at, in Unicode code points.
        end: The character after the last one.
    """

    segment: int | None
    start: JsonNumber
    end: JsonNumber


class PrefillSpanData(ResponseModel):
    """A marked piece of text with its label.

    Only the declared column of a dialogue can give an entity without a place. The page looks for
    its text; nothing here does.

    Attributes:
        label: Its label.
        text: Its words, only when it has no place.
        segment: Which input it is in, as in ``PrefillPositionData``.
        utterance: Which turn of a dialogue it is in, from 1; ``None`` when that is not known.
        start: The character it starts at, in its turn or text; ``None`` without a place.
        end: The character after the last one; ``None`` exactly when ``start`` is.
    """

    label: str
    text: str | None
    segment: int | None
    utterance: Annotated[int, Field(ge=1)] | None
    start: JsonNumber | None
    end: JsonNumber | None


class PrefillPartData(ResponseModel):
    """One part of a relation; never searched for in the text when it has no position.

    Attributes:
        text: Its words.
        position: Where it is, or ``None``.
        utterance: Which turn of a dialogue it is in, from 1; ``None`` when that is not known.
    """

    text: str
    position: PrefillPositionData | None
    utterance: Annotated[int, Field(ge=1)] | None


class PrefillTripleData(ResponseModel):
    """Two pieces of text, the words between them and, when given, the kind of relation."""

    first: PrefillPartData
    relation: PrefillPartData
    second: PrefillPartData
    relation_type: str | None


class PrefillScoreData(ResponseModel):
    """The number of one dimension."""

    name: str
    value: JsonNumber


class LabelPrefill(ResponseModel):
    """One label, or a free text."""

    shape: Literal["label"]
    value: str


class NumberPrefill(ResponseModel):
    """One score, neither rounded nor moved into the range."""

    shape: Literal["number"]
    value: JsonNumber


class LabelListPrefill(ResponseModel):
    """Labels of one level."""

    shape: Literal["label_list"]
    value: list[str]


class LabelPathsPrefill(ResponseModel):
    """Labels as whole paths from the root."""

    shape: Literal["label_paths"]
    value: list[list[str]]


class NumberMapPrefill(ResponseModel):
    """One score per dimension."""

    shape: Literal["number_map"]
    value: list[PrefillScoreData]


class SpansPrefill(ResponseModel):
    """Marked pieces of the text."""

    shape: Literal["spans"]
    value: list[PrefillSpanData]


class TriplesPrefill(ResponseModel):
    """Relations between pieces of the text."""

    shape: Literal["triples"]
    value: list[PrefillTripleData]


class EmptyPrefill(ResponseModel):
    """The item was looked at and there is nothing; the same whatever the output type takes."""

    shape: Literal["empty"]
    value: Annotated[list[object], Field(max_length=0)]


PrefillValue = Annotated[
    LabelPrefill
    | NumberPrefill
    | LabelListPrefill
    | LabelPathsPrefill
    | NumberMapPrefill
    | SpansPrefill
    | TriplesPrefill
    | EmptyPrefill,
    Field(discriminator="shape"),
]
"""The content of one prefill, told apart by ``shape``."""


class AnnotationWorkspacePrefillData(ResponseModel):
    """What one output type's answer starts with.

    Attributes:
        output_type: The ``key`` of an output type of the frame.
        value: The content.
    """

    output_type: str
    value: PrefillValue
