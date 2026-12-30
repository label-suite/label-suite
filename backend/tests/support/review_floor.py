"""A run whose items are really submitted, with reviewers to review them (review-assignment).

``add_floor`` writes a task with a run in progress: a roster of reviewers, each with pending
reviews prepared, and slots of signed-in annotators that a test submits through the real route. A
run holds one slot per item unless ``add_slot_on`` adds one. The answers are made up and hold no
ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Coroutine, Sequence
from dataclasses import dataclass, field
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.answer_revision import encode
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.work_states import RunType
from tests.support.annotation_list import member_of, ok_data
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.annotation_workspace import QUEUE, add_workspace, part_path
from tests.support.annotation_writes import Action, label, write_body, write_path
from tests.support.browser import Browser
from tests.support.publications import ReadyTask
from tests.support.review_units import give_unit, pending_unit
from tests.support.task_list import Role, sign_in
from tests.support.task_members import (
    json_request,
    membership_path,
    memberships_path,
    overview,
    status_path,
)
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = ["Annotator", "Floor", "add_floor", "pile_up", "put_on_roster"]


@dataclass(frozen=True)
class Annotator:
    """A signed-in annotator of the task."""

    browser: Browser
    member: uuid.UUID


async def _sending(
    db: AsyncSession,
    browser: Browser,
    slot_id: uuid.UUID,
    kind: RunType,
    *outputs: dict[str, Any],
    action: Action = "submission",
    revision: str | None = None,
    locale: str = "en",
) -> Coroutine[Any, Any, httpx.Response]:
    """Return the request that writes an answer to a slot through the real route, not sent yet.

    What it needs of the slot is read here, so several may be sent at the same time. It has the
    ``revision`` of the live answer unless another one is given.
    """
    await db.commit()
    slot = await db.get_one(TaskAnnotationAssignment, slot_id)
    record = AnnotationRecord
    found = await db.execute(
        select(record.id, record.version).where(
            record.assignment_id == slot_id, record.status != "abandoned"
        )
    )
    stored = found.one_or_none()
    current = encode(slot_id, None, 0) if stored is None else encode(slot_id, *stored)
    await db.commit()
    return browser.request(
        "PUT",
        write_path(slot.task_id, slot.dataset_item_id, action),
        csrf=True,
        params={"runType": kind},
        content=json.dumps(write_body(outputs or (label(),), revision or current)),
        headers={"Content-Type": "application/json", "Accept-Language": locale},
    )


@dataclass
class Floor:
    """A task with a run in progress.

    Attributes:
        db: The test session.
        ready: The task with its signed-in leader and its roster.
        kind: The stage in progress.
        work: Its run.
        annotators: The signed-in annotators.
        slots: The slots nobody submitted yet, in the order they were asked for.
        prepared: The slots with a prepared pending review, in the same way.
    """

    db: AsyncSession
    ready: ReadyTask
    kind: RunType
    work: WorkRun
    annotators: tuple[Annotator, ...]
    slots: tuple[uuid.UUID, ...]
    prepared: tuple[uuid.UUID, ...]
    holders: dict[uuid.UUID, Annotator] = field(default_factory=dict)

    @property
    def reviewers(self) -> tuple[uuid.UUID, ...]:
        """The memberships on the roster, in its order."""
        return self.ready.reviewers

    async def submit(self, *numbers: int, **how: Any) -> list[dict[str, Any]]:
        """Submit these slots, one after the other, and return each ``data``."""
        return [ok_data(await self.write(self.slots[number], **how)) for number in numbers]

    async def write(self, slot_id: uuid.UUID, *outputs: Any, **how: Any) -> httpx.Response:
        """Write an answer to a slot as whoever holds it."""
        return await (await self.sending(slot_id, *outputs, **how))

    async def sending(
        self, slot_id: uuid.UUID, *outputs: Any, **how: Any
    ) -> Coroutine[Any, Any, httpx.Response]:
        """Return the request of ``write``, not sent yet, to overlap it with another."""
        browser = self.holders[slot_id].browser
        return await _sending(self.db, browser, slot_id, self.kind, *outputs, **how)

    async def question(self, slot_id: uuid.UUID, *, locale: str = "en") -> httpx.Response:
        """Open the item of a slot as whoever holds it."""
        path = part_path(self.ready.id, f"{QUEUE}/{await self.item_of(slot_id)}")
        return await self.holders[slot_id].browser.request(
            "GET", path, params={"runType": self.kind}, headers={"Accept-Language": locale}
        )

    async def answer(self, slot_id: uuid.UUID) -> dict[str, Any]:
        """Return the answer that comes with the item of a slot."""
        answer: dict[str, Any] = ok_data(await self.question(slot_id))["answer"]
        return answer

    async def units(self) -> dict[uuid.UUID, uuid.UUID | None]:
        """Return whose each unit of the task is, as committed now."""
        await self.db.commit()
        unit = AnnotationReviewUnit
        rows = await self.db.execute(
            select(unit.assignment_id, unit.reviewer_membership_id).where(
                unit.task_id == self.ready.id
            )
        )
        return {slot: reviewer for slot, reviewer in rows.tuples()}

    async def given(self, *slots: uuid.UUID) -> list[int | None]:
        """Return the place on the roster of whom these units are; ``None`` for nobody."""
        units = await self.units()
        places = {member: place for place, member in enumerate(self.reviewers)}
        return [None if (who := units[slot]) is None else places[who] for slot in slots]

    async def pending(self) -> dict[uuid.UUID | None, int]:
        """Return the pending reviews of everybody who has any, and of nobody."""
        await self.db.commit()
        unit = AnnotationReviewUnit
        rows = await self.db.scalars(
            select(unit.reviewer_membership_id).where(
                unit.task_id == self.ready.id, unit.review_version == 0
            )
        )
        found: dict[uuid.UUID | None, int] = {}
        for reviewer in rows:
            found[reviewer] = found.get(reviewer, 0) + 1
        return found

    async def unassigned(self) -> int:
        """Return the unassigned reviews as member management shows them."""
        data = await overview(self.ready.leader, self.ready.id)
        shown: int = data["reviewAssignments"]["unassignedReviews"]
        return shown

    async def set_status(self, member: uuid.UUID, status: str) -> httpx.Response:
        """Disable or enable a member through the real route."""
        path = status_path(self.ready.id, member)
        return await json_request(self.ready.leader, "PUT", path, {"status": status})

    async def remove(self, member: uuid.UUID) -> httpx.Response:
        """Remove a member through the real route."""
        path = membership_path(self.ready.id, member)
        return await json_request(self.ready.leader, "DELETE", path)

    async def join(self, user_id: uuid.UUID, role: TaskRole = "reviewer") -> uuid.UUID:
        """Add an account through the real route and return its membership."""
        body = {"userId": str(user_id), "taskRole": role}
        sent = await json_request(self.ready.leader, "POST", memberships_path(self.ready.id), body)
        assert sent.status_code == 201, sent.text
        return uuid.UUID(sent.json()["data"]["id"])

    async def item_of(self, slot_id: uuid.UUID) -> uuid.UUID:
        """Return the item of a slot."""
        found = (await self.db.get_one(TaskAnnotationAssignment, slot_id)).dataset_item_id
        await self.db.commit()
        return found

    async def leader_id(self) -> uuid.UUID:
        """Return the account of the project leader."""
        found = (await self.db.get_one(Task, self.ready.id)).created_by_user_id
        await self.db.commit()
        return found

    async def user_of(self, member: uuid.UUID) -> uuid.UUID:
        """Return the account of a membership."""
        found = await self.db.scalar(
            select(TaskMembership.user_id).where(TaskMembership.id == member)
        )
        assert found is not None
        await self.db.commit()
        return found


async def add_floor(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    kind: RunType = "official_run",
    reviewers: int = 3,
    arbiters: int = 0,
    pending: Sequence[int | None] = (),
    slots: int = 1,
    annotators: int = 1,
    name: str = "a",
    **task: Any,
) -> Floor:
    """Write a task with a run in progress.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        kind: The stage in progress; the official run follows an ended round.
        reviewers: How many reviewers on the roster do not arbitrate.
        arbiters: How many do, after them.
        pending: Submitted items whose review waits: the place of its reviewer on the roster,
            ``None`` for a review nobody has.
        slots: Items still to be submitted, which the annotators hold in turn.
        annotators: How many annotators are signed in.
        name: What their Emails begin with.
        **task: More for ``add_ready_task``.
    """
    mine = await add_workspace(
        client,
        db,
        email=f"{name}0@example.com",
        annotators=0,
        reviewers=reviewers,
        arbiters=arbiters,
        **task,
    )
    ready, team = mine.task, [Annotator(mine.browser, mine.member)]
    for number in range(1, annotators):
        email = f"{name}{number}@example.com"
        browser = await sign_in(client, db, email, Role(ready.id, "annotator"))
        team.append(Annotator(browser, await member_of(db, ready.id, email)))
    held = [team[n % len(team)] for count in (len(pending), slots) for n in range(count)]
    members = [annotator.member for annotator in held]
    if kind == "dry_run":
        count = max(len(members), 1)
        run = await add_trial_round(db, ready.id, holders=members, item_count=count)
    else:
        trial = await add_trial_round(db, ready.id, ended=True, iaa_status="done")
        run = await add_official_run(db, ready.id, holders=members, round_id=trial.round_id)
        await db.execute(
            update(Task).where(Task.id == ready.id).values(status="official_run_in_progress")
        )
        await db.commit()
    work = WorkRun(ready.id, run.cycle_id, run.run_id)
    prepared = run.slots[: len(pending)]
    for slot, member, place in zip(prepared, members, pending, strict=False):
        await add_record(db, work, slot, member, "submitted", answer="positive")
        await give_unit(db, slot, None if place is None else ready.reviewers[place])
    return Floor(
        db,
        ready,
        kind,
        work,
        tuple(team),
        run.slots[len(pending) :],
        prepared,
        dict(zip(run.slots, held, strict=True)),
    )


async def put_on_roster(floor: Floor, member: uuid.UUID, *, arbitrates: bool = False) -> None:
    """Put a reviewer at the end of the task's roster, and commit."""
    row = TaskReviewerRosterMember(
        task_id=floor.ready.id,
        reviewer_membership_id=member,
        can_arbitrate=arbitrates,
        sort_order=99,
    )
    floor.db.add(row)
    await floor.db.commit()


async def pile_up(floor: Floor, count: int) -> None:
    """Leave ``count`` more submitted slots, on the item of the first open one, for nobody."""
    item_id = await floor.item_of(floor.slots[0])
    author, work = floor.annotators[0].member, floor.work
    slots = [
        TaskAnnotationAssignment(
            id=uuid.uuid4(),
            task_id=work.task_id,
            task_run_id=work.run_id,
            dataset_item_id=item_id,
            slot_no=number,
        )
        for number in range(2, count + 2)
    ]
    for start in range(0, count, 500):
        portion = slots[start : start + 500]
        floor.db.add_all(portion)
        await floor.db.flush()
        floor.db.add_all(
            AnnotationRecord(
                task_id=work.task_id,
                run_id=work.run_id,
                assignment_id=slot.id,
                author_membership_id=author,
                status="submitted",
                version=1,
                answer_payload={"outputs": []},
                saved_at=WHEN,
                submitted_at=WHEN,
            )
            for slot in portion
        )
        floor.db.add_all(pending_unit(slot) for slot in portion)
        await floor.db.commit()
