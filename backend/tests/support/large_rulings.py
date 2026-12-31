"""The reviews and rulings of a very large run, written in bulk (#1350).

``review_run_volume`` writes the run and says of each unit what became of it; the rows here are the
ones that sending a review and ruling on it leave. Of the history only those who submitted and
corrected a unit in dispute are there. The content is made up (Hard Rule 6).
"""

import hashlib
import json
import uuid
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Literal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
)
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.review_revisions import AnnotationReviewRevision
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from tests.support.large_records import WHEN, write_rows

__all__ = [
    "ENTITIES",
    "MANY",
    "RESOLVED_FROM",
    "NO_RULING",
    "Choice",
    "Outcome",
    "Rulings",
    "RULED_AT",
    "contents_of",
    "entities",
    "marked_answer",
    "next_of",
    "outcome_at",
    "write_outcomes",
]

ENTITIES = "entity_recognition"
MANY = 500
"""How many items are in dispute in the largest units."""
RULED_AT = WHEN + timedelta(hours=2)
_WORD = "made-up text "
"""What the text of every item repeats, see ``annotation_volume``."""

type Choice = Literal["annotator", "reviewer", "neither"]


@dataclass(frozen=True)
class Outcome:
    """What became of a unit that was reviewed.

    Attributes:
        slot: The unit.
        answer: What was submitted, as stored.
        dropped: How many of its entities, from the last, the reviewer took away. Without entities
            it is whether he chose another label. 0 when he accepted everything.
        ruler: Who ruled on it, if anybody did.
        choice: Whose side he took, or neither.
        only_first: Whether he took neither side of the first item alone, and the annotator's of
            the others.
        resolved: Whether the project leader took the annotator's side of what was left.
    """

    slot: uuid.UUID
    answer: dict[str, Any]
    dropped: int
    ruler: uuid.UUID | None = None
    choice: Choice = "neither"
    only_first: bool = False
    resolved: bool = False

    def choice_of(self, number: int) -> Choice:
        """Return what he chose of an item, from 1."""
        return "annotator" if self.only_first and number > 1 else self.choice


@dataclass(frozen=True)
class Rulings:
    """What there is of rulings in a run; the measured reviewer arbitrates then.

    Attributes:
        settled: How many of the settled units, from the first, a ruling settled.
        left: How many of the units in dispute, from the last, were left to the project leader.
        many: How many units in dispute have ``MANY`` items. The task then asks for entities, and
            nothing may be settled by a review.
        idle: Whether nothing waits for the review of the measured reviewer.
        resolved: How many of the units that were left, from the ``RESOLVED_FROM``-th in dispute,
            the project leader resolved, which settled them. They have one item each.
        one_left: Whether of the units with ``MANY`` items only the first one was left to him.
        nobody: Whether nobody arbitrates, so that the project leader rules on what is in dispute.
        parties: Whether two arbitrate and both are parties to every unit in dispute, so that he
            rules on it as well; neither of them is the measured reviewer.
    """

    settled: int = 0
    left: int = 0
    many: int = 0
    idle: bool = False
    resolved: int = 0
    one_left: bool = False
    nobody: bool = False
    parties: bool = False


NO_RULING = Rulings()


def entities(count: int) -> list[dict[str, Any]]:
    """Return so many entities in a text that repeats ``_WORD`` as often."""
    places = (number * len(_WORD) for number in range(count))
    return [
        {"label": "target", "text": "made-up", "start": start, "end": start + len("made-up")}
        for start in places
    ]


def _stored(kind: str, value: dict[str, Any]) -> dict[str, Any]:
    return {"kind": kind, "value": value, "bypassed": False, "bypass_reason": ""}


def marked_answer(count: int) -> dict[str, Any]:
    """Return a stored answer with so many entities."""
    return {"outputs": [_stored(ENTITIES, {"spans": entities(count)})]}


MARKED, MARKED_MOST = marked_answer(8), marked_answer(MANY + 1)
_MANY_FROM = 40
"""Where the units with ``MANY`` items begin, so that a few small ones are ruled on before them."""
RESOLVED_FROM = 200
"""Where the units begin that the project leader resolved, behind the small and the large ones."""


def contents_of(rulings: Rulings) -> list[str]:
    """Return the public halves of the first items: room for ``MARKED_MOST`` where it is."""
    if not rulings.many:
        return []
    return [
        json.dumps({"id": f"ITEM-{row}", "text": _WORD * (MANY + 1 if row > _MANY_FROM else 20)})
        for row in range(1, _MANY_FROM + rulings.many + 1)
    ]


def next_of(team: Sequence[uuid.UUID], place: int) -> uuid.UUID:
    """Return whose turn it is."""
    return team[place % len(team)]


def outcome_at(
    place: int,
    team: Sequence[uuid.UUID],
    settled: int,
    disputed: int,
    rulings: Rulings,
    label: dict[str, Any],
) -> Outcome:
    """Return what was submitted for the unit at a place, from 0, and what became of it.

    ``settled`` and ``disputed`` are those of ``add_large_review``. ``label`` is the answer of a
    task that does not ask for entities.
    """
    answer, dropped = label, int(settled <= place < settled + disputed)
    if rulings.many:
        is_large = 0 <= place - _MANY_FROM < rulings.many
        answer, dropped = (MARKED_MOST, MANY) if is_large else (MARKED, dropped)
    is_closed = place < rulings.settled
    is_left = 0 < settled + disputed - place <= rulings.left
    if not is_closed and not is_left:
        return Outcome(uuid.uuid4(), answer, dropped)
    # The last one on the roster rules, but not on what he reviewed.
    ruler = team[-2] if next_of(team, place) == team[-1] else team[-1]
    if is_closed:
        return Outcome(uuid.uuid4(), answer, dropped or 1, ruler, "reviewer")
    since = place - settled - RESOLVED_FROM
    return Outcome(
        *(uuid.uuid4(), answer, dropped or 1, ruler, "neither"),
        only_first=rulings.one_left and dropped > 1,
        resolved=0 <= since < rulings.resolved,
    )


def _reviewed(unit: Outcome) -> dict[str, Any]:
    """Return the answer as the reviewer left it."""
    [mine] = unit.answer["outputs"]
    if not unit.dropped:
        return dict(mine)
    if "spans" in mine["value"]:
        return _stored(mine["kind"], {"spans": mine["value"]["spans"][: -unit.dropped]})
    return _stored(mine["kind"], {"paths": [["negative"]]})


def _keys(unit: Outcome) -> list[str]:
    """Return the ``itemKey`` of everything in dispute, written out by hand."""
    spans = unit.answer["outputs"][0]["value"].get("spans")
    if not unit.dropped:
        return []
    if spans is None:
        return ["whole"]
    return [
        json.dumps([[None, None, each["start"], each["end"]], each["label"]], separators=(",", ":"))
        for each in spans[-unit.dropped :]
    ]


async def _tell(
    db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, units: list[Outcome]
) -> None:
    """Write who submitted each unit and who corrected it, as the cards are told of it."""
    record, unit = AnnotationRecord, AnnotationReviewUnit
    found = await db.execute(
        select(unit.assignment_id, record.author_membership_id, unit.reviewer_membership_id)
        .join(record, record.assignment_id == unit.assignment_id)
        .where(unit.run_id == run_id, record.run_id == run_id, unit.review_version > 0)
    )
    people = {slot: (author, reviewer) for slot, author, reviewer in found}

    def events() -> Iterator[dict[str, Any]]:
        for each in units:
            author, reviewer = people[each.slot]
            whole = {"task_id": task_id, "run_id": run_id, "assignment_id": each.slot}
            kind = each.answer["outputs"][0]["kind"]
            for number, (member, role, action, key, reason, snapshot) in enumerate(
                (
                    (author, "annotator", "submitted", None, "", each.answer),
                    (
                        *(reviewer, "reviewer", "modified", kind, "made up"),
                        {"outputs": [_reviewed(each)]},
                    ),
                ),
                start=1,
            ):
                yield whole | {
                    "id": uuid.uuid4(),
                    "event_no": number,
                    "actor_membership_id": member,
                    "actor_task_role": role,
                    "action": action,
                    "output_key": key,
                    "reason": reason,
                    "result_snapshot": snapshot,
                    "occurred_at": WHEN + timedelta(hours=number - 1),
                }

    await write_rows(db, AnnotationHistoryEvent, events())
    await db.commit()


def _resolutions(
    task_id: uuid.UUID, run_id: uuid.UUID, units: list[Outcome]
) -> Iterator[dict[str, Any]]:
    """Return what the project leader decided of the units he resolved."""
    for each in units:
        if each.resolved:
            yield {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "run_id": run_id,
                "assignment_id": each.slot,
                # Such a unit has one item, whose vote is called like the unit.
                "vote_id": each.slot,
                "batch_no": 1,
                "action": "annotator",
                "reason": "",
                "request_digest": "0" * 64,
                "resolved_by_membership_id": each.ruler,
                "resolved_at": RULED_AT,
            }


def _finals(units: list[Outcome]) -> Iterator[dict[str, Any]]:
    """Return the final answer of each unit that a ruling or a resolution settled."""
    for each in units:
        if each.ruler and (each.choice == "reviewer" or each.resolved):
            rests_on = "exception_annotator" if each.resolved else "arbitration_reviewer"
            more = {"left_out": [], "undecidable_with": [], "basis": [rests_on]}
            [submitted] = each.answer["outputs"]
            yield {
                "assignment_id": each.slot,
                "payload": {
                    "outputs": [submitted if each.resolved else _reviewed(each)],
                    **more,
                },
                "settled_at": RULED_AT,
            }


async def write_outcomes(
    db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, units: Iterable[Outcome]
) -> None:
    """Write one review of each unit and, for those somebody ruled on, the votes; commit.

    The unit itself already says that it was reviewed. That somebody ruled on it is written to it
    after its review, because the database takes no review of such a unit.
    """
    units = list(units)
    reviews = {each.slot: uuid.uuid4() for each in units}

    def sent() -> Iterator[dict[str, Any]]:
        for each in units:
            decided = {
                "output_key": each.answer["outputs"][0]["kind"],
                "decision": "modify" if each.dropped else "accept",
                "reason": "made up" if each.dropped else "",
                "answer_changed": bool(each.dropped),
                "answer": _reviewed(each),
            }
            yield {
                "id": reviews[each.slot],
                "assignment_id": each.slot,
                "version": 1,
                "answer_version": 1,
                "decision_payload": {"outputs": [decided]},
                "dispute_count": len(_keys(each)),
                "submitted_at": WHEN + timedelta(hours=1),
            }

    def votes() -> Iterator[dict[str, Any]]:
        for each in units:
            for number, key in enumerate(_keys(each) if each.ruler else (), start=1):
                yield {
                    "id": each.slot if each.resolved else uuid.uuid4(),
                    "task_id": task_id,
                    "run_id": run_id,
                    "assignment_id": each.slot,
                    "review_revision_id": reviews[each.slot],
                    "item_no": number,
                    "output_key": each.answer["outputs"][0]["kind"],
                    "item_key": key,
                    "item_digest": hashlib.sha256(key.encode()).hexdigest(),
                    "choice": each.choice_of(number),
                    "reason": "",
                    "ruled_by_membership_id": each.ruler,
                    "ruled_at": RULED_AT,
                }

    for model, rows in (
        (AnnotationReviewRevision, sent()),
        (AnnotationArbitrationVote, votes()),
        (AnnotationExceptionResolution, _resolutions(task_id, run_id, units)),
        (AnnotationFinalAnswer, _finals(units)),
    ):
        await write_rows(db, model, rows)
        await db.commit()
    await _tell(db, task_id, run_id, [each for each in units if each.dropped])
    unit, vote = AnnotationReviewUnit, AnnotationArbitrationVote
    first = select(vote.ruled_by_membership_id).where(
        vote.assignment_id == unit.assignment_id, vote.item_no == 1
    )
    ruled = select(vote.assignment_id).where(vote.run_id == run_id)
    await db.execute(
        update(unit)
        .where(unit.assignment_id.in_(ruled))
        .values(ruled_at=RULED_AT, ruled_by_membership_id=first.scalar_subquery())
        .execution_options(synchronize_session=False)
    )
    resolution = AnnotationExceptionResolution
    settled = select(resolution.assignment_id).where(resolution.run_id == run_id)
    await db.execute(
        update(unit)
        .where(unit.assignment_id.in_(settled))
        .values(settled_at=RULED_AT)
        .execution_options(synchronize_session=False)
    )
    await db.commit()
