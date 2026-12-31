"""A run that many annotators have submitted and many reviewers share (#1228, D9).

For the plans of ``test_review_volume.py`` and for ``annotation_volume.py``, which loads it to be
measured. Each item has one slot unless more are asked for. The rows are written in bulk the way
submitting and, for units that are settled or in dispute, sending a review leave them. The content
is made up and holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select, text, union_all, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskConfigVersion,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.work_states import RunType
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_volume import add_large_task
from tests.support.annotation_work import made_up
from tests.support.frozen_settings import default_fragments
from tests.support.large_contents import RELATIONS
from tests.support.large_records import WHEN, write_rows
from tests.support.large_rulings import (
    ENTITIES,
    NO_RULING,
    Outcome,
    Rulings,
    contents_of,
    next_of,
    outcome_at,
    write_outcomes,
)
from tests.support.review_reader_memory import large_answer
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = ["ANNOTATORS", "LargeReview", "Rulings", "add_large_review", "clear_large_review"]

ANNOTATORS = 40

SENT = made_up("positive")
SENT["outputs"][0]["value"]["paths"] *= 45
"""An answer of about 600 bytes, so that a read that touches it shows, with a label there is."""


@dataclass(frozen=True)
class LargeReview:
    """What was written.

    Attributes:
        task_id: The task.
        run_id: Its run.
        run_type: The stage of it.
        reviewer: The membership of the measured reviewer.
        unit_id: The unit to open: the last one that is assigned to him, or the last one that is
            in dispute and somebody else's when he arbitrates.
        item_id: The item of that unit.
        annotator: The membership of its annotator.
        many: The units with very many items in dispute.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    run_type: RunType
    reviewer: uuid.UUID
    unit_id: uuid.UUID
    item_id: uuid.UUID
    annotator: uuid.UUID
    many: tuple[uuid.UUID, ...] = ()

    @property
    def last(self) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID]:
        """What the measuring script takes, in its order."""
        return self.task_id, self.unit_id, self.item_id, self.annotator


@dataclass(frozen=True)
class _Unit:
    slot_no: int
    item: uuid.UUID
    annotator: uuid.UUID
    reviewer: uuid.UUID
    reviewed_at: datetime | None
    settled_at: datetime | None
    submitted: bool
    excluded: bool
    outcome: Outcome

    @property
    def slot(self) -> uuid.UUID:
        """The unit."""
        return self.outcome.slot


async def _people(
    db: AsyncSession, task_id: uuid.UUID, writer: uuid.UUID, user_id: uuid.UUID, reviewers: int
) -> tuple[list[uuid.UUID], list[uuid.UUID]]:
    """Return the annotators, ``writer`` first, and the reviewers, ``user_id`` last."""

    async def add(name: str) -> uuid.UUID:
        email = f"{uuid.uuid4().hex}@example.com"
        return (await add_user(db, email=email, name=name, plain=None)).id

    annotators = [writer]
    for number in range(1, ANNOTATORS):
        user = await add(f"Annotator {number}")
        annotators.append((await add_membership(db, task_id=task_id, user_id=user)).id)
    found = []
    for number in range(reviewers):
        user = user_id if number == reviewers - 1 else await add(f"Reviewer {number}")
        member = await add_membership(db, task_id=task_id, user_id=user, task_role="reviewer")
        found.append(member.id)
    return annotators, found


def _judges(team: list[uuid.UUID], rulings: Rulings) -> list[uuid.UUID]:
    """Return who of the reviewers arbitrates."""
    if rulings.nobody:
        return []
    return team[:2] if rulings.parties else team[-1:]


async def _parties(
    db: AsyncSession, task_id: uuid.UUID, team: list[uuid.UUID]
) -> tuple[uuid.UUID, uuid.UUID]:
    """Return who annotated and who reviewed every unit in dispute: the two who arbitrate."""
    reviewer, other = team[:2]
    user = await db.scalar(select(TaskMembership.user_id).where(TaskMembership.id == other))
    assert user is not None
    return (await add_membership(db, task_id=task_id, user_id=user)).id, reviewer


def _reviewed(place: int, settled: int, disputed: int) -> tuple[datetime | None, datetime | None]:
    """Return when the unit at a place, from 0, was reviewed and when it was settled."""
    if place < settled:
        return WHEN + timedelta(hours=1), WHEN + timedelta(hours=1)
    return (WHEN + timedelta(hours=1), None) if place < settled + disputed else (None, None)


async def add_large_review(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    items: int,
    reviewers: int,
    settled: int = 0,
    disputed: int = 0,
    per_item: int = 1,
    trial: bool = False,
    left: int = 0,
    large: int = 0,
    open_items: int = 0,
    excluded: int = 0,
    rulings: Rulings | None = None,
) -> LargeReview:
    """Write and commit a run of ``items`` submitted items that ``reviewers`` share in turn.

    Args:
        db: The session; committed.
        user_id: The measured account, which becomes the last reviewer.
        items: How many items the run has; at least 10.
        reviewers: How many reviewers there are, all on the roster.
        settled: How many units, from the first, are finalized.
        disputed: How many after those are in dispute; with any, the measured one arbitrates unless
            ``rulings`` say who else does.
        per_item: How many annotators submitted each item.
        trial: Whether it is a dry run instead of the official one.
        left: How many more annotators there were, who submitted nothing and are removed.
        large: How many items, from the first, have answers of 5 MiB each; the unit to open is one
            of the first then, and the task asks for relations.
        open_items: How many items, from the last, nobody has submitted.
        excluded: How many items, from the first, had all of their slots excluded in the end.
        rulings: What was ruled on. The measured reviewer did, or whoever is before him on the
            roster where he sent the review.
    """
    arbitrates, rulings = disputed > 0 or rulings is not None, rulings or NO_RULING
    first = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", name="Annotator 0")
    task = await add_large_task(db, first.id, items=items, contents=contents_of(rulings))
    marks = ENTITIES if rulings.many else None
    await _ask_for(db, task.task_id, RELATIONS if large else marks)
    annotators, team = await _people(db, task.task_id, task.member_id, user_id, reviewers)
    judges = _judges(team, rulings) if arbitrates else []
    parties = await _parties(db, task.task_id, team) if rulings.parties else None
    db.add_all(
        TaskReviewerRosterMember(
            task_id=task.task_id,
            reviewer_membership_id=member,
            can_arbitrate=member in judges,
            sort_order=place,
        )
        for place, member in enumerate(team)
    )
    await _add_former(db, task.task_id, left)
    run = await add_trial_round(db, task.task_id, ended=not trial, holders=(), per_item=per_item)
    if not trial:
        run = await add_official_run(db, task.task_id, round_id=run.round_id, holders=())
        await db.execute(
            update(Task).where(Task.id == task.task_id).values(status="official_run_in_progress")
        )
    await db.execute(update(TaskRun).where(TaskRun.id == run.run_id).values(item_count=items))
    waiting = team[:-1] if rulings.idle else team
    units = [
        _Unit(
            place % per_item + 1,
            task.items[place // per_item],
            *(
                parties
                if parties and settled <= place < settled + disputed
                else (
                    annotators[place % len(annotators)],
                    next_of(team if place < settled + disputed else waiting, place),
                )
            ),
            *_reviewed(place, settled, disputed),
            submitted=place < (items - open_items) * per_item,
            excluded=place < excluded * per_item,
            outcome=outcome_at(place, team, settled, disputed, rulings, SENT),
        )
        for place in range(items * per_item)
    ]
    await _write(db, task.task_id, run.run_id, run.cycle_id, units, large * per_item)
    outcomes = (each.outcome for each in units if each.reviewed_at)
    await write_outcomes(db, task.task_id, run.run_id, outcomes)
    await _exclude(db, user_id, units)
    theirs = [
        each for each in units if each.reviewed_at and not (each.settled_at or each.outcome.ruler)
    ]
    # When nothing of it can be reviewed, any one of them stands for the unit to open.
    mine = [each for each in units if each.reviewer == team[-1] and not each.reviewed_at] or units
    # Where everything was ruled on, the last one that was in dispute stands for it.
    theirs = theirs or [each for each in units if each.reviewed_at]
    last = [each for each in theirs if each.reviewer != team[-1]][-1] if disputed else mine[-1]
    last = mine[0] if large else last
    run_type: RunType = "dry_run" if trial else "official_run"
    return LargeReview(
        *(task.task_id, run.run_id, run_type, team[-1], last.slot, last.item, last.annotator),
        many=tuple(each.slot for each in units if each.outcome.dropped > 1),
    )


def _record(
    unit: _Unit, own: dict[str, Any], answer: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Return the row of a submitted answer; ``own`` names the task and the run."""
    return own | {
        "id": uuid.uuid4(),
        "assignment_id": unit.slot,
        "author_membership_id": unit.annotator,
        "answer_payload": unit.outcome.answer if answer is None else answer,
        "version": 1,
        "status": "submitted",
        "saved_at": WHEN,
        "submitted_at": WHEN,
    }


async def _ask_for(db: AsyncSession, task_id: uuid.UUID, kind: str | None) -> None:
    """Change what the task asks for before it has a run; what is searched stays the same."""
    if kind is None:
        return
    version_id = select(Task.current_config_version_id).where(Task.id == task_id)
    version = await db.get_one(TaskConfigVersion, await db.scalar(version_id))
    settings = {"outputs": [kind], "output_configs": default_fragments(kind)}
    version.config_payload = {**version.config_payload, **settings}
    await db.commit()


async def _add_former(db: AsyncSession, task_id: uuid.UUID, count: int) -> None:
    """Add annotators who left the task without submitting anything."""
    ids = [uuid.uuid4() for _ in range(count)]

    def accounts() -> Iterator[dict[str, Any]]:
        for number, user_id in enumerate(ids):
            name = f"Annotator {number % ANNOTATORS}"
            yield {
                "id": user_id,
                "email": f"{user_id.hex}@example.com",
                "name": name,
                "role": "user",
                "is_active": True,
            }

    def members() -> Iterator[dict[str, Any]]:
        for user_id in ids:
            yield {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "user_id": user_id,
                "task_role": "annotator",
                "membership_status": "removed",
            }

    await write_rows(db, User, accounts())
    await write_rows(db, TaskMembership, members())
    await db.commit()


async def _write(
    db: AsyncSession,
    task_id: uuid.UUID,
    run_id: uuid.UUID,
    cycle_id: uuid.UUID,
    units: list[_Unit],
    large: int,
) -> None:
    """Write the list, the slots, the records and the units, in the order their keys need.

    The first ``large`` records get an answer of 5 MiB and are written one by one, because each
    takes a hundred MB until the database has it.
    """
    own = {"task_id": task_id, "run_id": run_id}

    def listed() -> Iterator[dict[str, Any]]:
        for position, item in enumerate(dict.fromkeys(each.item for each in units), start=1):
            yield {
                "task_run_id": run_id,
                "dataset_item_id": item,
                "task_run_cycle_id": cycle_id,
                "list_position": position,
            }

    def slots() -> Iterator[dict[str, Any]]:
        for each in units:
            yield {
                "id": each.slot,
                "task_id": task_id,
                "task_run_id": run_id,
                "dataset_item_id": each.item,
                "slot_no": each.slot_no,
                "assignee_membership_id": each.annotator,
                "created_at": WHEN,
                "updated_at": WHEN,
            }

    def reviews() -> Iterator[dict[str, Any]]:
        for each in units:
            if not each.submitted:
                continue
            yield own | {
                "assignment_id": each.slot,
                "dataset_item_id": each.item,
                "reviewer_membership_id": each.reviewer,
                "review_version": 0 if each.reviewed_at is None else 1,
                "reviewed_at": each.reviewed_at,
                "settled_at": each.settled_at,
            }

    for model, rows in (
        (TaskRunItem, listed()),
        (TaskAnnotationAssignment, slots()),
        (AnnotationRecord, (_record(each, own) for each in units[large:] if each.submitted)),
        (AnnotationReviewUnit, reviews()),
    ):
        await write_rows(db, model, rows)
        await db.commit()
    for number, each in enumerate(units[:large]):
        output = {"kind": RELATIONS, "value": large_answer(number)}
        answer = {"outputs": [output | {"bypassed": False, "bypass_reason": ""}]}
        await write_rows(db, AnnotationRecord, iter([_record(each, own, answer)]))
        await db.commit()


async def _exclude(db: AsyncSession, user_id: uuid.UUID, units: list[_Unit]) -> None:
    """Exclude the slots that are to be excluded, and commit."""
    rows = (
        {
            "id": uuid.uuid4(),
            "assignment_id": each.slot,
            "excluded_by_user_id": user_id,
            "excluded_at": WHEN,
            "reason": "made up",
        }
        for each in units
        if each.excluded
    )
    await write_rows(db, TaskAnnotationExclusion, rows)
    await db.commit()


async def clear_large_review(db: AsyncSession, engine: AsyncEngine, run_id: uuid.UUID) -> None:
    """Take the large run's rows away, so that emptying the database does not take minutes.

    For each slot that is deleted PostgreSQL looks for its records, and without this it would pass
    all those that were deleted a moment ago. The few units a review was sent of stay, because
    neither a history nor a review is ever deleted.
    """
    event = AnnotationHistoryEvent
    unit = AnnotationReviewUnit
    reviewed = union_all(
        select(event.assignment_id).where(event.run_id == run_id),
        select(unit.assignment_id).where(unit.run_id == run_id, unit.review_version > 0),
    )
    for model in (AnnotationReviewDraft, AnnotationReviewUnit, AnnotationRecord):
        rows = delete(model).where(model.run_id == run_id, model.assignment_id.not_in(reviewed))
        await db.execute(rows.execution_options(synchronize_session=False))
    await db.commit()
    if engine.dialect.name == "postgresql":
        async with engine.connect() as conn:
            alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
            for name in ("annotation_review_draft", "annotation_review_unit", "annotation_record"):
                await alone.execute(text(f"VACUUM {name}"))
