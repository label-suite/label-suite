"""The review units of a ``World``, alike in two that differ in a test set (#1228, #1478).

The reviewer of ``annotation_world`` gets units of every kind by their place in the list, so that
two worlds may only differ in what the protected half of their datasets says (Hard Rule 6).
"""

import re
import uuid
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.models.rulings import AnnotationArbitrationVote
from tests.factories.tasks import add_membership
from tests.support.annotation_list import member_of
from tests.support.annotation_work import WorkRun
from tests.support.annotation_world import World
from tests.support.browser import Browser
from tests.support.history import add_slot_on
from tests.support.leak_scan import said
from tests.support.publications import ReadyTask
from tests.support.review_floor import Floor
from tests.support.review_sending import Sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer, call
from tests.support.ruling import really_rule
from tests.support.task_list import Role, sign_in, user_id_of

__all__ = [
    "REVIEWER_MAIL",
    "Asking",
    "leave_to_the_leader",
    "logged_lines",
    "open_to_the_leader",
    "set_up_review",
    "units_of_run",
    "without_now",
]

REVIEWER_MAIL = "reviewer@example.com"


_REVISION = re.compile(r'"revision":"(?:[0-9a-f]{64}|[0-9a-f]{32}:\d+)"')
_TIME = re.compile(r"\d{4}-\d\d-\d\dT[\d:.]+Z")
_PREPARED = "2026-12-25"
"""Everything a world is written with was before this day, and what is sent is after it."""


def without_now(text: str) -> str:
    """Leave out the times that come from the clock; the prepared ones are compared."""
    return _TIME.sub(lambda time: time[0] if time[0] < _PREPARED else "@", text)


_ID = re.compile(r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}")
_DURATION = re.compile(r"(?i)(duration\w*[=:] ?)[0-9.]+")


def logged_lines(caplog: pytest.LogCaptureFixture) -> list[str]:
    """Return every line the platform logged, in order, without what is random; and forget them."""
    lines = [
        f"{r.levelname} {r.name} {r.getMessage()} {r.exc_text or ''}"
        for r in caplog.records
        if r.name.startswith("app")
    ]
    caplog.clear()
    return [_DURATION.sub(r"\1-", _ID.sub("<id>", line)) for line in lines]


class Asking:
    """Asks as one person of a ``World`` and keeps what he is told, without what is random.

    Args:
        world: The world.
        names: What is random by the name it is told as (``set_up_review``).
        who: The person, one of ``world.people`` or anybody who is signed in.
        send: What sends an operation; ``call`` of a reviewer's without another.

    Attributes:
        told: Everything he was told, by what was asked.
    """

    def __init__(
        self,
        world: World,
        names: Mapping[str, str],
        who: str | Browser = "reviewer",
        send: Callable[..., Awaitable[httpx.Response]] = call,
    ) -> None:
        self._world, self._names, self._send = world, names, send
        self._who = world.people[who] if isinstance(who, str) else who
        self.told: dict[str, str] = {}

    def _plain(self, response: httpx.Response) -> str:
        body = response.json()
        text = said(response)
        for value in (str(self._world.task_id), body["timestamp"], body["traceId"]):
            text = text.replace(value, "-")
        for value, name in self._names.items():
            text = text.replace(value, name)
        text = re.sub(r'"guidelineId":"[0-9a-f-]{36}"', '"guidelineId":"-"', text)
        text = _REVISION.sub('"revision":"-"', text)
        return without_now(text)

    async def ask(self, operation: str, *, note: str = "", **how: Any) -> httpx.Response:
        """Send an operation and keep the answer; ``how`` is that of ``call``.

        ``note`` tells apart what is asked twice, or with something random.
        """
        response = await self._send(self._who, self._world.task_id, operation, **how)
        named = {
            name: self._names.get(str(value), value)
            for name, value in how.items()
            if name != "content"
        }
        body = how.get("content")
        if isinstance(body, dict):  # Its revision is random.
            named["sent"] = body.get("decisions") or note
        elif body is not None:
            named["size"] = len(body)
        key = " ".join(filter(None, (operation, note, str(named))))
        assert key not in self.told
        self.told[key] = self._plain(response)
        return response


async def units_of_run(db: AsyncSession) -> list[tuple[uuid.UUID, uuid.UUID, int]]:
    """Return every unit with its item and the item's place, in list order."""
    slot, listed, unit = TaskAnnotationAssignment, TaskRunItem, AnnotationReviewUnit
    rows = await db.execute(
        select(slot.id, slot.dataset_item_id, listed.list_position)
        .join(unit, unit.assignment_id == slot.id)
        .join(
            listed,
            (listed.task_run_id == slot.task_run_id)
            & (listed.dataset_item_id == slot.dataset_item_id),
        )
        .order_by(listed.list_position, slot.slot_no)
    )
    found = [(row[0], row[1], row[2]) for row in rows]
    await db.commit()
    return found


async def _as_reviewer(world: World, browser: Browser, member: uuid.UUID, mail: str) -> Reviewer:
    """Return somebody who reviews or rules in the world's dry run."""
    task_id = world.task_id
    floor = Floor(
        world.db,
        ReadyTask(task_id, browser, (), (member,)),
        "dry_run",
        WorkRun(task_id, task_id, task_id),
        (),
        (),
        (),
    )
    return Reviewer(floor, browser, member, await user_id_of(world.db, mail))


async def _really_review(
    world: World, slot: uuid.UUID, member: uuid.UUID, *, settled: bool
) -> None:
    """Send the review of a unit of the dry run as the world's reviewer, through the real route."""
    who = Sender(await _as_reviewer(world, world.people["reviewer"], member, REVIEWER_MAIL))
    decided = {"decision": "accept" if settled else "bypass", "reason": "before"}
    kinds = (await who.who.unit(slot))["answer"]["outputs"]
    await who.sent(slot, {each["outputType"]: decided for each in kinds})


async def set_up_review(world: World) -> dict[str, str]:
    """Give the reviewer units of every kind, by their place, and return what is random by name.

    Every annotator gets a name of his own, so that no code made from an account is told.
    """
    db, task_id = world.db, world.task_id
    member = await member_of(db, task_id, REVIEWER_MAIL, "reviewer")
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=member, can_arbitrate=False, sort_order=9
        )
    )
    others = (
        await db.scalars(
            select(TaskMembership.id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == "reviewer",
                TaskMembership.id != member,
            )
        )
    ).all()
    await db.commit()
    names = {}
    annotators = await db.execute(
        select(TaskMembership.id, User.id, User.email)
        .join(User, User.id == TaskMembership.user_id)
        .where(TaskMembership.task_id == task_id, TaskMembership.task_role == "annotator")
    )
    for membership_id, user_id, email in annotators.all():
        names[str(membership_id)] = f"<{email}>"
        await db.execute(update(User).where(User.id == user_id).values(name=f"人 {email}"))
    await db.commit()
    for run_id in await db.scalars(select(TaskRun.id).where(TaskRun.task_id == task_id)):
        names[str(run_id)] = "<run>"
    units = await units_of_run(db)
    assert len(units) >= 6
    for number, (slot, _, position) in enumerate(units):
        names[str(slot)] = f"<unit {number} at {position}>"
        await give_unit(db, slot, others[0] if number == 1 else member)
        if number in (2, 3):
            await _really_review(world, slot, member, settled=number == 3)
    # One item he still has to annotate himself.
    own = await add_membership(
        db, task_id=task_id, user_id=await user_id_of(db, REVIEWER_MAIL), task_role="annotator"
    )
    await add_slot_on(db, units[4][0], own.id)
    await db.commit()
    return names


async def open_to_the_leader(world: World, *numbers: int) -> None:
    """Bring these units into dispute and let nobody arbitrate any more; commit.

    Args:
        world: The world after ``set_up_review``.
        *numbers: Which of its units; the one ``set_up_review`` left in dispute is open as well.
    """
    db, task_id, roster = world.db, world.task_id, TaskReviewerRosterMember
    units = await units_of_run(db)
    member = await member_of(db, task_id, REVIEWER_MAIL, "reviewer")
    for number in numbers:
        await _really_review(world, units[number][0], member, settled=False)
    await db.execute(update(roster).where(roster.task_id == task_id).values(can_arbitrate=False))
    await db.commit()


async def leave_to_the_leader(world: World, *numbers: int) -> dict[str, str]:
    """Bring these units into dispute, let an arbiter take neither side, and name the exceptions.

    Args:
        world: The world after ``set_up_review``.
        *numbers: Which of its units; the one ``set_up_review`` left in dispute stays there too.
    """
    db, task_id = world.db, world.task_id
    units = await units_of_run(db)
    member = await member_of(db, task_id, REVIEWER_MAIL, "reviewer")
    for number in numbers:
        await _really_review(world, units[number][0], member, settled=False)
    mail = "arbiter@example.com"
    browser = await sign_in(world.http, db, mail, Role(task_id, "reviewer"))
    arbiter = await member_of(db, task_id, mail, "reviewer")
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=arbiter, can_arbitrate=True, sort_order=10
        )
    )
    await db.execute(update(User).where(User.email == mail).values(name="仲裁的人"))
    await db.commit()
    who = await _as_reviewer(world, browser, arbiter, mail)
    names: dict[str, str] = {}
    for number, (slot, _, _) in enumerate(units):
        if (await who.unit(slot))["branch"] == "arbitration":
            await really_rule(who, slot, "neither")
            votes = await db.scalars(
                select(AnnotationArbitrationVote.id).where(
                    AnnotationArbitrationVote.assignment_id == slot
                )
            )
            names |= {str(vote): f"<exception of {number}>" for vote in votes}
    await db.commit()
    return names
