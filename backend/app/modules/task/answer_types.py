"""The five shapes of an annotation answer as types (annotation-history D7).

They describe an answer that passed ``answer_values.check_answer_payload``; the keys, the unit
of positions and what each key means are defined in the data table dictionary
(§``annotation_record``, 「``answer_payload`` 的結構」).
"""

from typing import NotRequired, TypedDict

__all__ = [
    "AnswerOutput",
    "AnswerPayload",
    "LabelsValue",
    "Relation",
    "RelationsValue",
    "Score",
    "ScoresValue",
    "Span",
    "SpansValue",
    "TextPart",
    "TextValue",
]


class LabelsValue(TypedDict):
    """The labels chosen, each as its whole path from the root."""

    paths: list[list[str]]


class Score(TypedDict):
    """The number given in one dimension."""

    dimension: str
    value: int | float


class ScoresValue(TypedDict):
    """The scores, one per dimension that is filled in."""

    scores: list[Score]


class TextPart(TypedDict):
    """A piece of the source: its text and, when they are known, its place and label.

    ``start`` and ``end`` are there together or not at all. ``segment`` counts from 0 and
    ``utterance`` from 1.
    """

    text: str
    label: NotRequired[str]
    start: NotRequired[int]
    end: NotRequired[int]
    segment: NotRequired[int]
    utterance: NotRequired[int]


class Span(TypedDict):
    """A marked piece of the source; the same as ``TextPart`` with a label."""

    text: str
    label: str
    start: NotRequired[int]
    end: NotRequired[int]
    segment: NotRequired[int]
    utterance: NotRequired[int]


class SpansValue(TypedDict):
    """The spans marked."""

    spans: list[Span]


class Relation(TypedDict):
    """Two pieces of the source, the words that relate them and, if chosen, how."""

    subject: TextPart
    relation: TextPart
    object: TextPart
    type: NotRequired[str]


class RelationsValue(TypedDict):
    """The relations marked."""

    triples: list[Relation]


class TextValue(TypedDict):
    """A free text."""

    text: str


class AnswerOutput(TypedDict):
    """The answer to one output type; ``value`` is ``None`` when it is bypassed or not begun."""

    kind: str
    value: LabelsValue | ScoresValue | SpansValue | RelationsValue | TextValue | None
    bypassed: bool
    bypass_reason: str


class AnswerPayload(TypedDict):
    """A whole answer, as ``annotation_record.answer_payload`` and every snapshot store it."""

    outputs: list[AnswerOutput]
