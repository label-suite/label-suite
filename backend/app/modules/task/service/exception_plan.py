"""What a project leader's decision on an exception would leave, before anything is written.

It decides everything that can refuse the decision and works out what is stored, from what was read
of the unit alone (final-exceptions E5, E8, E10; system-design §確認處置). The refusals come in one
order, whether it is asked before or under the lock:

1. something of what he decides has changed: his item, or for an answer of his own its output type,
2. the decision is not possible: no answer of his own is taken here, it does not fit, or the side he
   takes does not fit together with what was decided before,
3. what would leave with it has changed since he read it: the relations that leave with an entity,
   or the entities he was given to choose from, whatever he decides. The platform works out both
   times itself, from the number of the confirmation he had read, so nothing of what the browser
   showed has to be believed.

Working it out can be slow and is not for the event loop. An error names a place and a code and
nothing that anyone wrote.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.core.schemas import ErrorDetail
from app.modules.task.answer_check import AnsweredItem
from app.modules.task.answer_diff import Output, compare
from app.modules.task.custom_answer import (
    CustomAnswer,
    SettledSide,
    check_custom_answer,
    ever_settled,
)
from app.modules.task.dispute_items import entity_source
from app.modules.task.errors import (
    ExceptionAlreadyResolvedError,
    ExceptionEntitiesChangedError,
    ExceptionInvalidError,
)
from app.modules.task.final_answer import (
    FinalAnswer,
    ItemChoice,
    MisfitCode,
    Resolved,
    final_answer,
    misfits,
    ruled_answer,
)
from app.modules.task.history_types import HistoryItem
from app.modules.task.schemas.exceptions import ExceptionResolutionRequest
from app.modules.task.service.exception_problems import custom_error_details
from app.modules.task.service.exception_unit import ExceptionUnit
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES
from app.modules.task.service.unit_rulings import Standing
from app.modules.task.work_states import RunType

__all__ = ["ResolutionPlan", "plan_resolution"]

type _ActionCode = Literal["custom_not_offered"] | MisfitCode

_ACTION_MESSAGES: dict[_ActionCode, str] = {
    "custom_not_offered": "No answer of your own can be given here",
    "overlap": ANSWER_PROBLEM_MESSAGES["overlap"],
    "too_many": ANSWER_PROBLEM_MESSAGES["too_many"],
}


@dataclass(frozen=True, slots=True)
class ResolutionPlan:
    """Everything a decision leaves.

    Attributes:
        unit: The unit it was worked out from.
        batch_no: Which confirmation of the unit it is.
        ids: By vote, the identifier of its resolution: one, or one for each item of the output
            type when he answered it himself.
        events: One per resolution, in the order of the items.
        left_out: The output types something was left out of by then.
        final: The final answer as it is stored; ``None`` while an item of the unit is open.
    """

    unit: ExceptionUnit = field(repr=False)
    batch_no: int
    ids: dict[uuid.UUID, uuid.UUID]
    events: tuple[HistoryItem, ...]
    left_out: frozenset[str]
    final: dict[str, Any] | None = field(repr=False)


def _invalid(codes: Sequence[_ActionCode]) -> ExceptionInvalidError:
    return ExceptionInvalidError(
        errors=[
            ErrorDetail(location="body", field="action", code=code, message=_ACTION_MESSAGES[code])
            for code in dict.fromkeys(codes)
        ]
    )


@dataclass(frozen=True, slots=True)
class _Decision:
    """The decision on one unit, applied to what held after some confirmation."""

    unit: ExceptionUnit
    request: ExceptionResolutionRequest
    numbers: tuple[int, ...]
    custom: Output | None

    def after(self, then: Standing) -> tuple[list[ItemChoice], Resolved]:
        """Return what holds for each item once it is applied."""
        choices: list[ItemChoice] = list(then.choices)
        for number in self.numbers:
            choices[number] = self.request.action
        customs = dict(then.resolved.customs)
        if self.custom is not None:
            customs[self.unit.opened.output_type] = self.custom
        return choices, Resolved(then.resolved.items | set(self.numbers), customs)

    def final(self, then: Standing) -> FinalAnswer:
        """Return the final answer it leads to, open while an item is."""
        unit, (choices, resolved) = self.unit.rulings, self.after(then)
        return final_answer(unit.annotator, unit.disputes, choices, unit.rules, resolved)

    def whole(self, then: Standing) -> tuple[Output, ...]:
        """Return the whole answer it leaves, whatever is still open."""
        unit, (choices, resolved) = self.unit.rulings, self.after(then)
        return ruled_answer(unit.annotator, unit.disputes, choices, unit.rules, resolved)

    def consequences(self, until: int, *, with_entities: bool) -> tuple[object, ...]:
        """Return what he was told would come with it after a confirmation, to compare.

        Args:
            until: The confirmation, from 0.
            with_entities: Whether he was given entities to choose from, which then count whatever
                he decides.
        """
        final = self.final(self.unit.rulings.standing(until))
        given = self.unit.connectable(until) if with_entities else None
        return final.left_out, final.undecidable_with, given


def _ever_given(unit: ExceptionUnit, until: int) -> list[Any] | None:
    """Return every entity he was ever given to choose from; ``None`` when he connects none."""
    if not unit.takes_entities:
        return None
    rulings = unit.rulings
    source = entity_source(unit.opened.output_type, rulings.rules)
    if source is None:
        return list(unit.shown_entities)
    numbers = {vote.id: number for number, vote in enumerate(rulings.votes)}
    taken: list[tuple[int, str]] = [(at, vote.choice) for at, vote in enumerate(rulings.votes)]
    then = [each for each in rulings.resolutions if each.batch_no <= until]
    taken += [(numbers[each.vote_id], each.action) for each in then]
    sides: list[SettledSide] = [
        (number, side)
        for number, whose in taken
        for side in ("annotator", "reviewer")
        if side == whose
    ]
    customs = rulings.standing(until).resolved.customs.values()
    return ever_settled(source, rulings.annotator, rulings.disputes, sides, customs, rulings.rules)


def _check_unchanged(unit: ExceptionUnit, request: ExceptionResolutionRequest) -> None:
    """Raise when what he decides is not as he read it."""
    rulings, number = unit.rulings, unit.number
    is_open = rulings.standing().choices[number] == "neither"
    # A number nobody can have read says no more than that he has not seen what there is.
    if not is_open or request.resolution_revision > rulings.revision:
        raise ExceptionAlreadyResolvedError
    if request.action == "custom":
        own = {rulings.votes[each].id for each in unit.of_opened_type()}
        since = [e for e in rulings.resolutions if e.batch_no > request.resolution_revision]
        if any(each.vote_id in own for each in since):
            raise ExceptionAlreadyResolvedError


def _custom(
    unit: ExceptionUnit, run_type: RunType, request: ExceptionResolutionRequest
) -> Output | None:
    """Return the answer he wrote as it is stored, ``None`` when he took a side or left it out.

    Raises:
        ExceptionInvalidError: None is taken here, or it does not fit.
    """
    if request.custom_answer is None:
        return None
    if unit.custom_refusal(run_type) is not None:
        raise _invalid(["custom_not_offered"])
    sent = CustomAnswer(
        unit.opened.output_type, request.custom_answer.value, request.custom_answer.bypassed
    )
    item: AnsweredItem = unit.item
    given = _ever_given(unit, request.resolution_revision)
    errors = check_custom_answer(sent, unit.rulings.rules, item, given)
    if errors:
        raise ExceptionInvalidError(errors=custom_error_details(errors))
    return sent.output


def plan_resolution(
    unit: ExceptionUnit, run_type: RunType, request: ExceptionResolutionRequest
) -> ResolutionPlan:
    """Return what the decision leaves; it can be slow and is not for the event loop.

    Args:
        unit: The unit as it is now, with the item he decides on opened.
        run_type: The stage.
        request: What he decided and what he had read.

    Raises:
        ExceptionAlreadyResolvedError: His item was resolved, or for an answer of his own any item
            of its output type since he read it.
        ExceptionInvalidError: The decision is not possible; it has everything that is wrong.
        ExceptionEntitiesChangedError: What would leave with it, or what he could choose from, is
            not what he has seen.
    """
    _check_unchanged(unit, request)
    rulings, now = unit.rulings, unit.rulings.standing()
    custom = _custom(unit, run_type, request)
    numbers = (unit.number,) if custom is None else tuple(unit.of_opened_type())
    decision = _Decision(unit, request, numbers, custom)
    choices, resolved = decision.after(now)
    wrong = misfits(rulings.annotator, rulings.disputes, choices, rulings.rules, resolved)
    if wrong:
        raise _invalid([each.code for each in wrong])
    seen = request.resolution_revision
    if seen != rulings.revision:
        given = unit.custom_refusal(run_type, seen) is None
        before, after = (
            decision.consequences(each, with_entities=given) for each in (seen, rulings.revision)
        )
        if before != after:
            raise ExceptionEntitiesChangedError
    final = decision.final(now)
    ids = {rulings.votes[number].id: uuid.uuid4() for number in numbers}
    return ResolutionPlan(
        unit=unit,
        batch_no=rulings.revision + 1,
        ids=ids,
        events=_events(decision, now, final, ids),
        left_out=frozenset(
            item.output_type
            for item, choice in zip(rulings.disputes.items, choices, strict=True)
            if choice == "exclude"
        ),
        final=None if final.outputs is None else final.payload,
    )


def _events(
    decision: _Decision, now: Standing, final: FinalAnswer, ids: dict[uuid.UUID, uuid.UUID]
) -> tuple[HistoryItem, ...]:
    """Return one event per item; the last one has the answer when its output type changed."""
    unit, kind = decision.unit.rulings, decision.unit.opened.output_type
    whole, form = decision.whole(now), unit.rules.outputs[kind].answer
    before = ruled_answer(unit.annotator, unit.disputes, now.choices, unit.rules, now.resolved)
    [was], [has] = ([each for each in one if each["kind"] == kind] for one in (before, whole))
    is_left_out = decision.request.action == "exclude"
    changed = not is_left_out and not compare(was, has, form).same
    snapshot = {"outputs": [dict(each) for each in final.outputs or whole]}
    return tuple(
        HistoryItem(
            assignment_id=unit.assignment_id,
            action="excluded" if is_left_out else "exception_resolved",
            output_key=kind,
            reason=decision.request.reason,
            answer_changed=changed,
            snapshot=snapshot if changed and number == decision.numbers[-1] else None,
            source_id=ids[unit.votes[number].id],
        )
        for number in decision.numbers
    )
