"""An answer the project leader writes himself, and the entities it may connect.

Spec 04-02 §最終例外池是最後一道出口 clauses 11 and 12; final-exceptions E8, E11. The browser checks
the same before it sends; ``tests/contracts/custom_answer_cases.json`` holds both to it.

- Only the output type he answered is looked at, exactly as he sent it. What another output type is
  by now neither excuses nor changes it.
- It passes ``check_answer`` like an annotator's answer, but "unable to determine" needs no reason.
- What a control that begins empty cannot make is not taken: a mark without a place, and an end of
  a relation that is no entity he was ever given to choose from.

Whether an entity still is there when the unit is settled is told by the same ``Connectable``
(``final_answer``). Pure functions that look at registered shapes and never at the name of an output
type (Hard Rule 5). An error holds a position and a code and nothing that anyone wrote.
"""

from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any, Literal

from app.modules.task.answer_check import (
    AnsweredItem,
    AnswerErrorCode,
    SentOutput,
    check_answer,
)
from app.modules.task.answer_diff import WHOLE, Mark, Output, entry_key, is_one_value
from app.modules.task.answer_settings import AnswerRules
from app.modules.task.answer_values import answer_entries, position
from app.modules.task.dispute_items import Disputes, End

__all__ = [
    "Connectable",
    "CustomAnswer",
    "CustomError",
    "CustomErrorCode",
    "SettledSide",
    "check_custom_answer",
    "ever_settled",
]

type CustomErrorCode = AnswerErrorCode | Literal["place_required", "not_connectable"]
"""What can be wrong: what an annotator may not send, a mark without a place, or an end that is no
entity he was given."""

_ENDS: tuple[End, ...] = ("subject", "object")
_PARTS = ("subject", "relation", "object")
_AT, _SENT_AT = "outputs.0", "customAnswer"


class Connectable:
    """Some entities, and which ends of a relation connect to one of them.

    An end does when it has the place of an entity. An entity without a place is known by its
    words, and by its turn when it names one. It is made once for all relations of an answer.

    Args:
        entities: The entities; what has no type of its own is just a place in the text.
    """

    def __init__(self, entities: Iterable[Mark]) -> None:
        self._placed: defaultdict[object, set[str | None]] = defaultdict(set)
        self._words: defaultdict[tuple[str, int | None], set[str | None]] = defaultdict(set)
        for each in entities:
            place = position(each)
            if place is None:
                self._words[each["text"], each.get("utterance")].add(each.get("label"))
            else:
                self._placed[place].add(each.get("label"))

    def _types(self, end: Mark) -> set[str | None]:
        """Return the types of the entities an end connects to; none when it connects to none."""
        words = end["text"]
        return {
            *self._placed.get(position(end), ()),
            *self._words.get((words, None), ()),
            *(self._words.get((words, end["utterance"]), ()) if "utterance" in end else ()),
        }

    def has_both_ends(self, relation: Mapping[str, Mark]) -> bool:
        """Return whether the subject and the object of a relation connect to an entity."""
        return all(self._types(relation[end]) for end in _ENDS)

    def offers(self, end: Mark) -> bool:
        """Return whether an end can be one of these: it connects and says no other type."""
        types = self._types(end)
        return bool(types) and ("label" not in end or end["label"] in types)


@dataclass(frozen=True, slots=True)
class CustomAnswer:
    """What he sent.

    Attributes:
        output_type: The output type of the item he opened.
        value: The answer; whatever JSON it is.
        bypassed: Whether it is "unable to determine".
    """

    output_type: str
    value: Any = field(repr=False)
    bypassed: bool

    @property
    def output(self) -> Output:
        """The answer as it is stored, once it has passed ``check_custom_answer``."""
        return {
            "kind": self.output_type,
            "value": self.value,
            "bypassed": self.bypassed,
            "bypass_reason": "",
        }


@dataclass(frozen=True, slots=True)
class CustomError:
    """One thing that is wrong.

    Attributes:
        field: Where, in the key names of the request, such as ``customAnswer.value.spans.0``.
        code: What is wrong.
    """

    field: str
    code: CustomErrorCode


def _narrowed(rules: AnswerRules, output_type: str) -> AnswerRules:
    return replace(rules, outputs={output_type: rules.outputs[output_type]})


def _cannot_be_made(
    presentation: str, value: Mapping[str, Any], given: Connectable | None, wrong: Collection[str]
) -> Iterable[CustomError]:
    """Yield what an annotator may send and an empty control cannot make.

    ``wrong`` are the places of the entries that have a fault already; they are not looked at.
    """
    if presentation not in ("spans", "relations"):
        return
    [name] = value
    for index, entry in enumerate(value[name]):
        where = f"{_SENT_AT}.value.{name}.{index}"
        if where in wrong:
            continue
        marks = [entry] if presentation == "spans" else [entry[part] for part in _PARTS]
        if any("start" not in mark for mark in marks):
            yield CustomError(where, "place_required")
        elif given is not None and not all(given.offers(entry[end]) for end in _ENDS):
            yield CustomError(where, "not_connectable")


def check_custom_answer(
    sent: CustomAnswer, rules: AnswerRules, item: AnsweredItem, given: Iterable[Mark] | None
) -> tuple[CustomError, ...]:
    """Return everything that is wrong with an answer of his own, each once.

    The largest answer takes a while, so it is not to be called on the event loop.

    Args:
        sent: What he sent.
        rules: What the settings of the run ask of an answer.
        item: The item it answers.
        given: Of relations, every entity that was ever given to him to choose from
            (``ever_settled``, or what the dataset has when the task marks no entities); ``None``
            for any other shape.
    """
    checked = check_answer(
        [SentOutput(sent.output_type, sent.value, sent.bypassed, "")],
        _narrowed(rules, sent.output_type),
        item,
        draft=False,
    )
    errors: list[CustomError] = [
        CustomError(each.field.replace(_AT, _SENT_AT, 1) if _AT in each.field else _SENT_AT, code)
        for each in checked.errors
        if (code := each.code) != "bypass_reason_required"
    ]
    entries = f"{_SENT_AT}.value."
    faults = {each.field for each in errors if each.field.startswith(entries)}
    is_readable = all(
        each.field in faults or each.code not in ("invalid_shape", "not_markable")
        for each in errors
    )
    if isinstance(sent.value, Mapping) and is_readable and not sent.bypassed:
        shape = rules.outputs[sent.output_type].answer.presentation
        links = None if given is None else Connectable(given)
        errors += _cannot_be_made(shape, sent.value, links, faults)
    return tuple(dict.fromkeys(errors))


type SettledSide = tuple[int, Literal["annotator", "reviewer"]]
"""An item, by its number in ``Disputes.items``, and whose side of it was taken."""


def ever_settled(
    source: str,
    annotator: Sequence[Output],
    disputes: Disputes,
    sides: Iterable[SettledSide],
    customs: Iterable[Output],
    rules: AnswerRules,
) -> list[Mark]:
    """Return every entity that was settled at some time, also one that is gone by now.

    Rulings and resolutions are only added, so nothing has to be played back: what was settled up to
    some time are the entities nobody disputes, each side that was taken until then and every answer
    the project leader had written.

    Args:
        source: The output type of the entities.
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        sides: Every side that was taken until then, of any output type.
        customs: Every answer he had written until then, of any output type.
        rules: What the settings ask of an answer.
    """
    form = rules.outputs[source].answer
    if is_one_value(form):
        return []
    disputed = {item.item_key for item in disputes.items if item.output_type == source}
    [submitted] = [each for each in annotator if each["kind"] == source]
    found: list[Mark] = []
    if WHOLE not in disputed and not submitted["bypassed"]:
        entries = answer_entries(form.presentation, submitted["value"])
        found += [each for each in entries if entry_key(form, each) not in disputed]
    for number, whose in sides:
        item = disputes.items[number]
        value = (item.annotator if whose == "annotator" else item.reviewer).value
        if item.output_type == source and value is not None:
            found += answer_entries(form.presentation, value)
    for output in customs:
        if output["kind"] == source and not output["bypassed"]:
            found += answer_entries(form.presentation, output["value"])
    return found
