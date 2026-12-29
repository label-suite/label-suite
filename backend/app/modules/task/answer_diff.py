"""What two answers to one output type differ in (spec 04-02 §差異比對; annotation-review-unit D5).

The one rule on the platform: whether a reviewer changed an answer, what is in dispute and whether
an answer changed since somebody decided on it are all told here. The browser compares by the same
list of cases, ``tests/contracts/answer_diff_cases.json``. Only the registered shape of an output
type is looked at and never its name (Hard Rule 5); what makes two entries the same one is
``answer_values.merge_key``. Pure functions; nothing here is written down or logged.
"""

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.answer_values import answer_entries, merge_key

__all__ = [
    "WHOLE",
    "DiffItem",
    "Mark",
    "Output",
    "OutputDiff",
    "answer_mark",
    "compare",
    "entry_key",
    "is_one_value",
    "mark_text",
]

type Output = Mapping[str, Any]
"""The answer to one output type as it is stored: ``value``, ``bypassed`` and ``bypass_reason``."""

type Mark = Mapping[str, Any]
"""A span or a part of a relation, as ``answer_values`` defines them."""

WHOLE = "whole"
"""The key of an answer that is compared as a whole. No entry has it: theirs begin with ``[``."""


@dataclass(frozen=True, slots=True)
class DiffItem:
    """One thing two answers differ in.

    Attributes:
        item_key: The same for the same item every time, and of no other in the output type.
        before: The annotator's entry or value; ``None`` when it was added.
        after: The reviewer's; ``None`` when it was taken away.

    When one side bypassed the output type, both are the whole ``Output``.
    """

    item_key: str = field(repr=False)
    before: Any = field(repr=False)
    after: Any = field(repr=False)


@dataclass(frozen=True, slots=True)
class OutputDiff:
    """Everything two answers to one output type differ in.

    Attributes:
        items: What only the annotator has, then what only the reviewer has, each in the order of
            its answer. A dimension that both scored is one item.
    """

    items: tuple[DiffItem, ...]

    @property
    def same(self) -> bool:
        """Whether there is no difference."""
        return not self.items


def is_one_value(form: AnswerFormat) -> bool:
    """Return whether an answer has one value and no entries to compare."""
    return form.presentation == "text" or form.max_paths == 1


def _value(output: Output, form: AnswerFormat) -> Mapping[str, Any] | None:
    """Return the value, or ``None`` when nothing is in it: there is one way to be empty."""
    value: Mapping[str, Any] | None = output["value"]
    if value is None:
        return None
    held = (
        value["text"] if form.presentation == "text" else answer_entries(form.presentation, value)
    )
    return value if held else None


def _entries(output: Output, form: AnswerFormat) -> dict[str, Any]:
    """Return the entries by a key that is a text, in their order."""
    value = _value(output, form)
    entries = [] if value is None else answer_entries(form.presentation, value)
    return {entry_key(form, entry): entry for entry in entries}


def entry_key(form: AnswerFormat, entry: Any) -> str:
    """Return the ``item_key`` an entry has in every difference; it holds text of the answer."""
    return _written(merge_key(form.presentation, entry))


def _written(key: object) -> str:
    return json.dumps(key, ensure_ascii=False, separators=(",", ":"))


def compare(annotator: Output, reviewer: Output, form: AnswerFormat) -> OutputDiff:
    """Return what the reviewer's answer changes of the annotator's.

    Two bypassed answers are the same whatever their reasons are, and an empty value is the same
    as none. A score has to be exactly equal: the tolerance of the agreement has no part in this.

    Args:
        annotator: An answer that passed ``check_answer_payload``.
        reviewer: Another one to the same output type.
        form: The registered shape of that output type.
    """
    if annotator["bypassed"] and reviewer["bypassed"]:
        return OutputDiff(())
    if annotator["bypassed"] or reviewer["bypassed"]:
        return OutputDiff((DiffItem(WHOLE, annotator, reviewer),))
    if is_one_value(form):
        before, after = _value(annotator, form), _value(reviewer, form)
        return OutputDiff(() if before == after else (DiffItem(WHOLE, before, after),))
    old, new = _entries(annotator, form), _entries(reviewer, form)
    # Only a score says more than its key: which dimension it is of.
    scored = form.presentation == "scores"
    changed = [
        DiffItem(key, entry, new.get(key))
        for key, entry in old.items()
        if key not in new or (scored and new[key]["value"] != entry["value"])
    ]
    added = [DiffItem(key, None, entry) for key, entry in new.items() if key not in old]
    return OutputDiff((*changed, *added))


def mark_text(mark: Mark, texts: Sequence[str]) -> str:
    """Return the words of a mark, taken from the text where it has a place.

    What was noted with the mark never moves its place, and is only used when it has none.

    Args:
        mark: A span or a part of a relation.
        texts: The text; the two of a pair, or the turns of a dialogue, in order.

    Raises:
        IndexError: The mark is in a text that is not there; a programming error.
    """
    if "start" not in mark:
        noted: str = mark["text"]
        return noted
    index: int = mark["utterance"] - 1 if "utterance" in mark else mark.get("segment", 0)
    start, end = int(mark["start"]), int(mark["end"])
    return texts[index][start:end]


def _number(value: float) -> int | float:
    """Return one way to write a number: 3 and 3.0 are the same score."""
    return int(value) if value == int(value) else value


def answer_mark(output: Output, form: AnswerFormat) -> str:
    """Return a mark that changes when the answer does, to tell it from the one decided on.

    Two answers without a difference have the same mark, with one exception: the reason of a
    bypass counts, because a reviewer decides while reading it. The order of entries does not.

    Args:
        output: An answer that passed ``check_answer_payload``.
        form: The registered shape of its output type.

    Returns:
        64 hexadecimal digits. They go only to whoever may see the answer itself.
    """
    held: object
    value = _value(output, form)
    if form.presentation == "text":
        held = None if value is None else value["text"]
    else:
        entries = _entries(output, form)
        scored = form.presentation == "scores"
        held = sorted(
            [key, _number(entry["value"]) if scored else None] for key, entry in entries.items()
        )
    told = _written([form.presentation, bool(output["bypassed"]), output["bypass_reason"], held])
    return hashlib.sha256(told.encode()).hexdigest()
