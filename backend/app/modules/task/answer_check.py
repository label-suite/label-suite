"""An annotator's answer compared with the task's settings and the item (annotation-submission D7).

``check_answer`` tells everything that is wrong at once, so that an annotator who submits hears it
all, and puts the answer into the form it is stored in. The shape and whether an answer is
complete are judged by ``check_answer_payload`` alone; here is only what needs the settings or the
item's texts. An output type is known by what ``output_types.json`` and ``output_settings.json``
register for it, never by its name (Hard Rule 5); ``answer_settings`` reads that.

An error holds a position and a code and nothing that anyone wrote. The browser checks the same
before it sends; ``tests/contracts/answer_check_cases.json`` holds both to the same answers.
Positions count Unicode code points. Nothing here reads the database.
"""

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.modules.task.answer_settings import AnswerRules, OutputRules
from app.modules.task.answer_values import AnswerProblem, check_answer_payload
from app.modules.task.item_fields import ItemField

__all__ = [
    "BYPASS_REASON_MAX_LENGTH",
    "AnswerError",
    "AnswerErrorCode",
    "AnsweredItem",
    "CheckedAnswer",
    "Places",
    "SentOutput",
    "answered_item",
    "check_answer",
    "overlaps",
    "placed",
]

BYPASS_REASON_MAX_LENGTH = 500
"""The most characters of the reason for "unable to determine"."""

type AnswerErrorCode = Literal[
    "invalid_shape",
    "duplicate",
    "unknown_option",
    "required",
    "bypass_reason_required",
    "settings_incomplete",
    "bypass_not_allowed",
    "too_many",
    "out_of_range",
    "too_long",
    "segment_missing",
    "out_of_text",
    "text_mismatch",
    "overlap",
    "input_missing",
    "not_markable",
]
"""What can be wrong; the meaning of each is in ``api-contract.md`` §``ANNOTATION_INVALID``."""


type Places = Literal["text", "segment", "utterance", "none"]
"""How a place says which text it is in: it does not, there is one; by the part of the pair, from
0; by the turn of the dialogue, from 1; or nothing can be marked at all."""


@dataclass(frozen=True, slots=True)
class AnsweredItem:
    """The item as far as an answer is compared with it.

    Attributes:
        texts: The texts places are in, as the annotator sees them, in order: those of the
            inputs, or of every turn of a dialogue. None for a dialogue without any text.
        places: How a place names one of them.
        is_pair: Whether it is a pair, both sides of which have to be there.
    """

    texts: tuple[str, ...] = field(repr=False)
    places: Places
    is_pair: bool


def answered_item(fields: Sequence[ItemField], *, is_pair: bool) -> AnsweredItem:
    """Return the item an answer is compared with, from the fields the annotator sees.

    Args:
        fields: The question as ``item_fields`` returns it; the references do not count.
        is_pair: Whether the task's input is a pair.
    """
    inputs = [each for each in fields if each.role == "input"]
    turns = next((each.turns for each in inputs if each.turns is not None), None)
    if turns is not None:
        return AnsweredItem(tuple(turn.text for turn in turns), "utterance", is_pair)
    places: Places = "segment" if is_pair else "text"
    if any(each.format == "raw_turns" for each in inputs):
        places = "none"
    return AnsweredItem(tuple(each.text for each in inputs), places, is_pair)


@dataclass(frozen=True, slots=True)
class SentOutput:
    """The answer to one output type as it was sent; ``value`` may be anything."""

    output_type: str = field(repr=False)
    value: Any = field(repr=False)
    bypassed: bool
    bypass_reason: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class AnswerError:
    """One thing that is wrong.

    Attributes:
        field: Where, in the key names of the request and counting from 0, such as
            ``outputs.1.value.spans.0`` or ``outputs.0.bypassReason``.
        code: What is wrong.
    """

    field: str
    code: AnswerErrorCode


@dataclass(frozen=True, slots=True)
class CheckedAnswer:
    """The result of a check.

    Attributes:
        payload: The answer as it is stored (``annotation_record.answer_payload``); only to be
            stored when there is no error.
        errors: Everything that is wrong, each once.
    """

    payload: dict[str, Any] = field(repr=False)
    errors: tuple[AnswerError, ...]


def _follow(
    sent: Sequence[SentOutput], rules: AnswerRules
) -> tuple[list[SentOutput], frozenset[int]]:
    """Bypass what takes its entities from a bypassed output type, for the same reason.

    What was sent for it does not count, nor whether it may be bypassed itself. Bypassing it
    alone changes nothing about where its entities come from.

    Returns:
        The answer, and the places of what was changed.
    """
    reasons: dict[str, str] = {}
    for each in sent:
        if each.bypassed:
            reasons.setdefault(each.output_type, each.bypass_reason)
    outputs = list(sent)
    changed: set[int] = set()
    for index, each in enumerate(sent):
        own = rules.outputs.get(each.output_type)
        source = None if own is None else own.follows
        if source in rules.outputs and source in reasons:
            outputs[index] = SentOutput(each.output_type, None, True, reasons[source])
            changed.add(index)
    return outputs, frozenset(changed)


def _named_text(part: Mapping[str, Any], item: AnsweredItem) -> str | None:
    """Return the text a place is in, or ``None`` when it names none that is there."""
    if item.places == "utterance":
        index = part.get("utterance", 0) - 1
        is_named = "utterance" in part and "segment" not in part
    else:
        index = part.get("segment", 0)
        is_named = "utterance" not in part and ("segment" in part) == (item.places == "segment")
    return item.texts[index] if is_named and index < len(item.texts) else None


def _place_error(part: Mapping[str, Any], item: AnsweredItem) -> AnswerErrorCode | None:
    """Return what is wrong with the place of a piece of text; one without a place is fine.

    Words that differ from their place are refused and never corrected: a browser that counted
    in other units would store other words, and nobody would find out. Without a place a turn may
    be named all the same, and then has to be there; the words are not looked for in it.
    """
    if "start" not in part and "utterance" not in part:
        return None
    text = _named_text(part, item)
    if text is None:
        return "segment_missing"
    if "start" not in part:
        return None
    start, end = part["start"], part["end"]
    if end > len(text):
        return "out_of_text"
    words = part["text"]
    if len(words) != end - start or not text.startswith(words, start):
        return "text_mismatch"
    return None


type _Entries = Mapping[int, Any]
"""The entries of a value that have no fault yet, by their place in the list."""
type _Faults = Iterator[tuple[int, AnswerErrorCode]]


def _label_faults(entries: _Entries, rules: OutputRules, _item: AnsweredItem) -> _Faults:
    return (
        (index, "unknown_option")
        for index, path in entries.items()
        if tuple(path) not in rules.options
    )


def _score_faults(entries: _Entries, rules: OutputRules, _item: AnsweredItem) -> _Faults:
    """The step does not matter: a prefilled 3.4 stays what it is."""
    for index, score in entries.items():
        bounds = rules.ranges.get(score["dimension"])
        if bounds is None or not bounds[0] <= score["value"] <= bounds[1]:
            yield index, "out_of_range"


type Placed = tuple[int, int, int, int]
"""A span with a place: which text it is in, where it begins, its place in the list, its end."""


def placed(index: int, span: Mapping[str, Any]) -> Placed | None:
    """Return a span as ``overlaps`` compares it, ``None`` without a place."""
    if "start" not in span:
        return None
    return span.get("utterance", span.get("segment", 0)), span["start"], index, span["end"]


def _span_faults(entries: _Entries, rules: OutputRules, item: AnsweredItem) -> _Faults:
    found: list[Placed] = []
    for index, span in entries.items():
        if (span["label"],) not in rules.options:
            yield index, "unknown_option"
        wrong = _place_error(span, item)
        if wrong is not None:
            yield index, wrong
        elif (at := placed(index, span)) is not None:
            found.append(at)
    if not rules.may_overlap:
        yield from ((later, "overlap") for _, later in overlaps(found))


def overlaps(spans: Iterable[Placed]) -> Iterator[tuple[int, int]]:
    """Name every span that begins before an earlier one has ended, after that earlier one.

    They are sorted by where they begin, then by their place in the list, so that each is
    compared once with the one before it that reaches furthest, however many there are. A span
    that shares a character with any other is in a pair, on one side or the other.
    """
    text, reach, furthest = -1, 0, -1
    for where, start, index, end in sorted(spans):
        if where != text:
            text, reach = where, 0
        if start < reach:
            yield furthest, index
        if end > reach:
            reach, furthest = end, index


def _relation_faults(entries: _Entries, rules: OutputRules, item: AnsweredItem) -> _Faults:
    """The ends need not be entities of the answer, and their labels are only shown."""
    for index, relation in entries.items():
        if "type" in relation and (relation["type"],) not in rules.options:
            yield index, "unknown_option"
        for name in ("subject", "relation", "object"):
            wrong = _place_error(relation[name], item)
            if wrong is not None:
                yield index, wrong


_ENTRY_FAULTS: Mapping[str, Callable[[_Entries, OutputRules, AnsweredItem], _Faults]] = {
    "labels": _label_faults,
    "scores": _score_faults,
    "spans": _span_faults,
    "relations": _relation_faults,
}
"""What to look at in each entry; a text has none."""

_MARKS = frozenset({"spans", "relations"})
"""The shapes that are answered by marking the text."""

_UNSOUND = frozenset({"invalid_shape", "duplicate", "unknown_option"})
"""What makes the rest of an output, or of an entry, not worth looking at."""


def _value_errors(
    where: str, value: Any, rules: OutputRules, item: AnsweredItem, flawed: frozenset[str]
) -> Iterator[AnswerError]:
    """Return what is wrong with a value of the right shape, apart from its flawed entries."""
    ((name, held),) = value.items()
    faults = _ENTRY_FAULTS.get(rules.answer.presentation)
    if faults is None:
        if 0 < rules.longest < len(held):
            yield AnswerError(where, "too_long")
        return
    if 0 < rules.most_entries < len(held):
        yield AnswerError(where, "too_many")
    at = f"{where}.value.{name}"
    entries = {i: entry for i, entry in enumerate(held) if f"{at}.{i}" not in flawed}
    for index, code in faults(entries, rules, item):
        yield AnswerError(f"{at}.{index}", code)


_SENT_AS = {"kind": "outputType", "bypass_reason": "bypassReason"}
"""The keys of an output that the request calls otherwise than what is stored."""


def _as_sent(position: str) -> str:
    above, _, key = position.rpartition(".")
    return f"{above}.{_SENT_AS.get(key, key)}"


def _is_begun(value: Any) -> bool:
    return any(value.values()) if isinstance(value, dict) else value is not None


def _output_errors(
    where: str,
    output: SentOutput,
    rules: OutputRules | None,
    item: AnsweredItem,
    problems: Sequence[AnswerProblem],
) -> list[AnswerError]:
    """Return what is wrong with one output: the problems of its shape, then all others."""
    marks = rules is not None and rules.answer.presentation in _MARKS
    if marks and item.places == "none" and _is_begun(output.value):
        return [AnswerError(where, "not_markable")]
    errors = [AnswerError(_as_sent(each.position), each.code) for each in problems]
    unsound = {each.position for each in problems if each.code in _UNSOUND}
    flawed = frozenset(
        at for at in unsound if at.startswith(f"{where}.value.") and at[-1].isdecimal()
    )
    if rules is None or unsound > flawed:
        return errors
    if output.bypassed:
        if not rules.allows_bypass:
            errors.append(AnswerError(where, "bypass_not_allowed"))
        if len(output.bypass_reason) > BYPASS_REASON_MAX_LENGTH:
            errors.append(AnswerError(f"{where}.bypassReason", "too_long"))
    elif output.value is not None:
        errors.extend(_value_errors(where, output.value, rules, item, flawed))
    return errors


def check_answer(
    sent: Sequence[SentOutput], rules: AnswerRules, item: AnsweredItem, *, draft: bool
) -> CheckedAnswer:
    """Compare an answer with the settings and the item.

    A pure function. The largest answer takes a while, so it is not to be called on the event
    loop.

    Args:
        sent: The answer, one entry per output type in the order of the settings.
        rules: What the settings ask of it.
        item: The item it answers.
        draft: Whether an answer that is not begun or not complete is fine.

    Returns:
        The answer as it is stored, and everything that is wrong with it.
    """
    if not rules.outputs:
        return CheckedAnswer({}, (AnswerError("outputs", "settings_incomplete"),))
    # One more than there are types cannot be right, and the rest would only take time.
    outputs, following = _follow(sent[: len(rules.types.keys()) + 1], rules)
    payload = {
        "outputs": [
            {
                "kind": each.output_type,
                "value": each.value,
                "bypassed": each.bypassed,
                "bypass_reason": each.bypass_reason,
            }
            for each in outputs
        ]
    }
    problems = check_answer_payload(
        payload,
        rules.types,
        draft=draft,
        bypass_reason_required=not draft,
        empty_lists_allowed=draft,
        expected_dimensions=rules.dimensions,
        expected_outputs=tuple(rules.outputs),
    )
    by_output: dict[str, list[AnswerProblem]] = {}
    for problem in problems:
        by_output.setdefault(".".join(problem.position.split(".")[:2]), []).append(problem)
    errors = [AnswerError(each.position, each.code) for each in by_output.get("outputs", ())]
    if not draft and item.is_pair and not all(text.strip() for text in item.texts):
        errors.append(AnswerError("outputs", "input_missing"))
    for index, output in enumerate(outputs):
        where = f"outputs.{index}"
        own = by_output.get(where, [])
        if index in following:
            # Its reason is told where it was written; only its place in the answer is its own.
            errors.extend(AnswerError(where, each.code) for each in own if each.position == where)
            continue
        own_rules = rules.outputs.get(output.output_type)
        errors.extend(_output_errors(where, output, own_rules, item, own))
    return CheckedAnswer(payload, tuple(dict.fromkeys(errors)))
