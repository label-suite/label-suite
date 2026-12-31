"""A ruling as it is sent, compared with what is in dispute (annotation-arbitration D4).

An arbiter and a project leader rule in the same way: every item once, all of them decided, and the
choices have to fit together. A place is named by its number, and never its key, which holds text of
the answer. Pure functions; ``prepared_ruling`` can be slow and is not for the event loop.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.core.schemas import ErrorDetail
from app.modules.task.errors import ArbitrationInvalidError
from app.modules.task.final_answer import MisfitCode, misfits
from app.modules.task.repository.rulings import VoteRow
from app.modules.task.schemas.arbitration import ItemRulingRequest
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES
from app.modules.task.service.ruling_writer import ItemRuling, Ruling, ruling_of
from app.modules.task.service.unit_rulings import UnitRulings

__all__ = ["ArbitrationItemsError", "PreparedRuling", "is_same_ruling", "prepared_ruling"]

type _Place = tuple[int | None, Literal["unknown_option", "duplicate", "required"]]
type _Code = Literal["ruling_required"] | MisfitCode

_MESSAGES: Mapping[_Code, str] = {
    "ruling_required": "A ruling is required",
    "overlap": ANSWER_PROBLEM_MESSAGES["overlap"],
    "too_many": ANSWER_PROBLEM_MESSAGES["too_many"],
}
"""The fixed English message of each code of an item."""


class ArbitrationItemsError(ValueError):
    """The ruling does not have every item in dispute exactly once.

    Attributes:
        problems: The place of each one that is too many, from 0, or ``None`` for one that is
            missing, and what is wrong. It holds nothing that was sent.
    """

    def __init__(self, problems: Sequence[_Place]):
        super().__init__("a ruling does not have every item once")
        self.problems = tuple(problems)


@dataclass(frozen=True, slots=True)
class _Order:
    """Where each item in dispute is in the request.

    Attributes:
        places: The place of each, in the order of the items.
    """

    places: tuple[int, ...]

    @classmethod
    def of(cls, sent: Sequence[ItemRulingRequest], unit: UnitRulings) -> "_Order":
        """Return it.

        Raises:
            ArbitrationItemsError: An item is missing, there twice or not in dispute.
        """
        wanted = {(item.output_type, item.item_key) for item in unit.disputes.items}
        problems: list[_Place] = []
        found: dict[tuple[str, str], int] = {}
        for place, each in enumerate(sent):
            key = (each.output_type, each.item_key)
            if key not in wanted:
                problems.append((place, "unknown_option"))
            elif key in found:
                problems.append((place, "duplicate"))
            else:
                found[key] = place
        if len(found) < len(wanted):
            problems.append((None, "required"))
        if problems:
            raise ArbitrationItemsError(problems)
        return cls(tuple(found[i.output_type, i.item_key] for i in unit.disputes.items))


@dataclass(frozen=True, slots=True)
class PreparedRuling:
    """A ruling that can be written, and the unit it is on."""

    unit: UnitRulings = field(repr=False)
    ruling: Ruling


def prepared_ruling(unit: UnitRulings, sent: Sequence[ItemRulingRequest]) -> PreparedRuling:
    """Work out what the ruling leaves; it can be slow.

    Raises:
        ArbitrationItemsError: The ruling does not have every item in dispute exactly once.
        ArbitrationInvalidError: An item was not decided or the choices do not fit together; it
            has everything that is wrong, by the places of the request.
    """
    places = _Order.of(sent, unit).places
    in_order = [sent[place] for place in places]
    choices = [each.choice for each in in_order]
    wrong: list[tuple[int, _Code]] = [
        (place, "ruling_required")
        for place, choice in zip(places, choices, strict=True)
        if choice is None
    ]
    wrong += [
        (places[each.item], each.code)
        for each in misfits(unit.annotator, unit.disputes, choices, unit.rules)
    ]
    if wrong:
        raise ArbitrationInvalidError(
            errors=[
                ErrorDetail(
                    location="body", field=f"items.{place}", code=code, message=_MESSAGES[code]
                )
                for place, code in sorted(wrong, key=lambda each: each[0])
            ]
        )
    decided = [ItemRuling(each.choice, each.reason) for each in in_order if each.choice is not None]
    return PreparedRuling(unit, ruling_of(unit, decided))


def is_same_ruling(votes: Sequence[VoteRow], sent: Sequence[ItemRulingRequest]) -> bool:
    """Return whether a ruling that is stored is the one that was sent; its order is no matter."""
    stored = {(v.output_key, v.item_key): (v.choice, v.reason) for v in votes}
    asked = {(e.output_type, e.item_key): (e.choice, e.reason) for e in sent}
    return len(asked) == len(sent) and asked == stored
