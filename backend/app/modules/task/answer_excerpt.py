"""What the reviewer's list writes of one answer (spec 04-01 第 68、69 條, Q68).

Which way an answer is written comes from the registered form of its output type and never from its
name (Hard Rule 5). A word or a relation has a line of its own, in pieces: the page breaks a line
between two of them first, so that a type is not torn apart. An answer can have 5 MiB, so writing
stops at the last character there is room for. The words a language has for "nothing" and "could
not tell" are the page's.
"""

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_names import LabelNames
from app.modules.task.answer_statistics import relation_name
from app.modules.task.value_text import readable

__all__ = ["EXCERPT_LENGTH", "AnsweredForm", "excerpt", "label_text", "shortened"]

EXCERPT_LENGTH = 40
"""The most code points written of one answer or of one name; line breaks do not count."""

_MORE = "…"

type _Piece = Iterable[str]
"""A text in parts that are put together only as far as there is room."""


@dataclass(frozen=True, slots=True)
class AnsweredForm:
    """How the answers to one output type of a task are read.

    Attributes:
        presentation: The registered form of the answers.
        names: The labels of its settings.
        dimensions: The names of its dimensions, in the settings' order.
    """

    presentation: Presentation
    names: LabelNames
    dimensions: tuple[str, ...]


def label_text(path: Sequence[str]) -> str:
    """Return the name of a label with every level of a tree."""
    return " / ".join(path)


def shortened(name: str) -> str:
    """Return a name with at most ``EXCERPT_LENGTH`` characters, then "…"."""
    short = name if len(name) <= EXCERPT_LENGTH else name[:EXCERPT_LENGTH] + _MORE
    return readable(short)


def _number(score: float) -> str:
    """Return a score as short as it can be told apart: 5 and not 5.0."""
    return str(int(score)) if score == int(score) else repr(score)


def _separated(texts: Iterable[str]) -> Iterator[str]:
    for number, text in enumerate(texts):
        if number:
            yield ", "
        yield text


def _labels(form: AnsweredForm, value: Mapping[str, Any]) -> Iterator[list[_Piece]]:
    if value["paths"]:
        yield [_separated(label_text(form.names.path(path)) for path in value["paths"])]


def _scores(form: AnsweredForm, value: Mapping[str, Any]) -> Iterator[list[_Piece]]:
    given = {each["dimension"]: each["value"] for each in value["scores"]}
    written = [_number(given[name]) for name in form.dimensions if name in given]
    if written and len(form.dimensions) == 1:
        yield [written]
    elif written:
        yield [("[", *_separated(written), "]")]


def _spans(_form: AnsweredForm, value: Mapping[str, Any]) -> Iterator[list[_Piece]]:
    for span in value["spans"]:
        yield [(span["text"],), ("(", span["label"], ")")]


def _relations(_form: AnsweredForm, value: Mapping[str, Any]) -> Iterator[list[_Piece]]:
    for each in value["triples"]:
        subject, object_ = each["subject"]["text"], each["object"]["text"]
        yield [(subject, "→"), (object_,), ("(", relation_name(each), ")")]


def _text(_form: AnsweredForm, value: Mapping[str, Any]) -> Iterator[list[_Piece]]:
    yield [(value["text"],)]


_LINES: Mapping[
    Presentation, Callable[[AnsweredForm, Mapping[str, Any]], Iterator[list[_Piece]]]
] = {
    "labels": _labels,
    "scores": _scores,
    "spans": _spans,
    "relations": _relations,
    "text": _text,
}


def excerpt(form: AnsweredForm, value: Mapping[str, Any] | None) -> list[list[str]] | None:
    """Return the beginning of an answer in lines of pieces, or ``None`` when there is none.

    Args:
        form: How the answers to its output type are read.
        value: The stored value; ``None`` when the output type was not answered.

    Raises:
        LookupError: The answer has a label the settings do not have.
    """
    lines: list[list[str]] = []
    if value is None:
        return None
    left = EXCERPT_LENGTH
    for pieces in _LINES[form.presentation](form, value):
        line: list[str] = []
        for piece in pieces:
            written, is_whole = _fitting(piece, left)
            left -= len(written)
            if written:
                line.append(readable(written))
            if not is_whole:
                # What has no room at all leaves its mark on the last piece there is.
                (line or lines[-1])[-1] += _MORE
                return [*lines, line] if line else lines
        if line:
            lines.append(line)
    return lines or None


def _fitting(piece: _Piece, room: int) -> tuple[str, bool]:
    """Return as much of a piece as there is room for, and whether that is all of it."""
    written = ""
    for part in piece:
        more = room - len(written)
        written += part[:more]
        if len(part) > more:
            return written, False
    return written, True
