"""Sending reviews through the real route, and reading what they left (#1229).

``desk`` writes a run with submitted units of one signed-in reviewer. ``Sender`` sends a review as
the page would: it goes on from the unit it has read, and gives back every answer that was not
changed. The content is made up and holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    Task,
    TaskMembership,
    TaskTrialRound,
)
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from tests.support.annotation_list import ok_data, set_config
from tests.support.annotation_writes import label, output
from tests.support.closing import RunningTask
from tests.support.frozen_settings import default_fragments
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit
from tests.support.review_workspace import (
    NOT_REVIEWED,
    SUBMISSION,
    Reviewer,
    as_reviewer,
    review_body,
)

__all__ = [
    "MANY",
    "ANSWERS",
    "ONE",
    "TEXT",
    "THREE",
    "TWO",
    "Kept",
    "Sender",
    "desk",
    "floor_of",
    "kept",
    "really_review",
    "running_of",
    "sender",
]

ONE, TWO, TEXT = "single_label", "multi_label", "free_text"
THREE = (ONE, TWO, TEXT)
MANY = output(TWO, {"paths": [["emotion"], ["surprise"]]})
ANSWERS: Mapping[str, dict[str, Any]] = {
    ONE: label(),
    TWO: MANY,
    TEXT: output(TEXT, {"text": "made up"}),
}


@dataclass(frozen=True)
class Sender:
    """A reviewer who sends reviews of what he has read.

    Attributes:
        who: The signed-in reviewer.
        seen: The ``reviewRevision`` of each unit after what he sent.
    """

    who: Reviewer
    seen: dict[uuid.UUID, str] = field(default_factory=dict)

    async def body(
        self, unit: uuid.UUID, chosen: Mapping[str, Mapping[str, Any]] | None = None, **more: Any
    ) -> dict[str, Any]:
        """Return the review of a unit as it is read now; everything is accepted.

        Args:
            unit: The unit.
            chosen: By output type, what differs: the decision, the reason or the answer.
            **more: More of the body, by the name of its field.
        """
        told = await self.who.unit(unit)
        outputs = [
            {name: each[name] for name in ("outputType", "value", "bypassed", "bypassReason")}
            | {"decision": "accept", "reason": ""}
            | dict((chosen or {}).get(each["outputType"], {}))
            for each in told["answer"]["outputs"]
        ]
        return review_body(
            outputs, told["answer"]["revision"], self.seen.get(unit, NOT_REVIEWED), **more
        )

    async def send_body(self, unit: object, body: Mapping[str, Any], **how: Any) -> httpx.Response:
        """Send this body for a unit; ``how`` is that of ``call``."""
        return await self.who.ask(SUBMISSION, unit=unit, content=dict(body), **how)

    async def send(
        self, unit: uuid.UUID, chosen: Mapping[str, Mapping[str, Any]] | None = None, **more: Any
    ) -> httpx.Response:
        """Read a unit and send its review."""
        return await self.send_body(unit, await self.body(unit, chosen, **more))

    async def sent(
        self, unit: uuid.UUID, chosen: Mapping[str, Mapping[str, Any]] | None = None, **more: Any
    ) -> dict[str, Any]:
        """Send a review that has to succeed; return its ``data``."""
        data = ok_data(await self.send(unit, chosen, **more))
        self.seen[unit] = str(int(self.seen.get(unit, NOT_REVIEWED)) + 1)
        return data


async def sender(client: httpx.AsyncClient, floor: Floor, member: uuid.UUID) -> Sender:
    """Sign a reviewer of the floor in, to send reviews."""
    return Sender(await as_reviewer(client, floor, member))


async def floor_of(db: AsyncSession, running: RunningTask) -> Floor:
    """Return a run of the closing-action tests as a floor, to send its reviews.

    Those tasks are written without the settings of their output types, which a review needs.
    """
    await set_config(db, running.id, output_configs=default_fragments(ONE))
    return Floor(db, running.ready, running.kind, running.work, (), running.slots, ())


async def running_of(db: AsyncSession, floor: Floor) -> RunningTask:
    """Return the floor's run as the shared checks of closing actions take it."""
    rounds = select(TaskTrialRound.id).where(
        TaskTrialRound.task_run_cycle_id == floor.work.cycle_id
    )
    [round_id] = await db.scalars(rounds)
    await db.commit()
    return RunningTask(floor.ready, floor.kind, round_id, floor.work, floor.slots)


async def really_review(
    floor: Floor, slot: uuid.UUID, member: uuid.UUID, *, settled: bool = False, times: int = 1
) -> None:
    """Hand a unit to a reviewer on the roster and send his reviews of it through the real route.

    Args:
        floor: The floor with the run of ``floor.kind`` in progress.
        slot: The submitted slot.
        member: The reviewer.
        settled: Whether the last review accepts everything; the others leave a dispute.
        times: How many reviews he sends.
    """
    await give_unit(floor.db, slot, member)
    who = await sender(floor.ready.leader.client, floor, member)
    kinds = [each["outputType"] for each in (await who.who.unit(slot))["answer"]["outputs"]]
    for number in range(1, times + 1):
        reason = {"decision": "bypass", "reason": f"review {number}"}
        accepts = settled and number == times
        await who.sent(slot, {} if accepts else dict.fromkeys(kinds, reason))
    await floor.db.rollback()


async def desk(
    client: httpx.AsyncClient, db: AsyncSession, *, outputs: Sequence[str] = (ONE,), **how: Any
) -> tuple[Floor, Sender]:
    """Return a run whose submitted units are all the first reviewer's, and that reviewer.

    Args:
        client: The test client of the app.
        db: The test session; committed.
        outputs: The output types, each answered with something made up.
        **how: More for ``add_floor``; ``slots`` are submitted through the real route.
    """
    task: dict[str, Any] = {"reviewers": 2, "slots": 1, "kind": "dry_run"} | how
    floor = await add_floor(client, db, outputs=outputs, **task)
    jia = await sender(client, floor, floor.reviewers[0])
    for slot in floor.slots:
        response = await floor.write(slot, *(ANSWERS[key] for key in outputs))
        assert response.status_code == 200, response.text
        await give_unit(db, slot, jia.who.member)
    return floor, jia


@dataclass(frozen=True)
class Kept:
    """Everything a review, a ruling or a resolution can touch, as committed now, in a fixed order.

    ``members`` are the memberships without their last activity, ``active`` that alone.
    """

    revisions: list[AnnotationReviewRevision]
    votes: list[AnnotationArbitrationVote]
    resolutions: list[AnnotationExceptionResolution]
    finals: list[AnnotationFinalAnswer]
    units: list[AnnotationReviewUnit]
    drafts: list[AnnotationReviewDraft]
    events: list[AnnotationHistoryEvent]
    records: list[tuple[Any, ...]]
    members: list[tuple[Any, ...]]
    active: dict[uuid.UUID, Any]
    tasks: list[tuple[Any, ...]]

    def written(self) -> tuple[Any, ...]:
        """Return all of it in a form that can be compared."""

        def plain(rows: Sequence[Any]) -> list[tuple[Any, ...]]:
            return [
                tuple(getattr(row, column.key) for column in row.__mapper__.column_attrs)
                for row in rows
            ]

        return (
            plain(self.revisions),
            plain(self.votes),
            plain(self.resolutions),
            plain(self.finals),
            plain(self.units),
            plain(self.drafts),
            plain(self.events),
            self.records,
            self.members,
            self.active,
            self.tasks,
        )


async def kept(db: AsyncSession) -> Kept:
    """Read it all again, whatever the session held."""
    await db.rollback()
    fresh = {"populate_existing": True}

    async def every(model: Any, *order: Any) -> list[Any]:
        return list(await db.scalars(select(model).order_by(*order).execution_options(**fresh)))

    async def plain(model: Any) -> list[tuple[Any, ...]]:
        columns = [column for column in model.__table__.columns if column.key != "last_activity_at"]
        return sorted((tuple(row) for row in await db.execute(select(*columns))), key=repr)

    revision, unit, event = AnnotationReviewRevision, AnnotationReviewUnit, AnnotationHistoryEvent
    vote, resolution = AnnotationArbitrationVote, AnnotationExceptionResolution
    active = await db.execute(select(TaskMembership.id, TaskMembership.last_activity_at))
    found = Kept(
        revisions=await every(revision, revision.assignment_id, revision.version),
        votes=await every(vote, vote.assignment_id, vote.item_no),
        resolutions=await every(
            resolution, resolution.assignment_id, resolution.batch_no, resolution.vote_id
        ),
        finals=await every(AnnotationFinalAnswer, AnnotationFinalAnswer.assignment_id),
        units=await every(unit, unit.assignment_id),
        drafts=await every(AnnotationReviewDraft, AnnotationReviewDraft.id),
        events=await every(event, event.assignment_id, event.event_no),
        records=await plain(AnnotationRecord),
        members=await plain(TaskMembership),
        active={member: at for member, at in active.tuples()},
        tasks=await plain(Task),
    )
    db.expunge_all()
    await db.rollback()
    return found
