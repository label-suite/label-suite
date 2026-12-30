"""Reading and resolving what an arbiter took neither side of, through the real routes (#1517).

``call`` sends one of the four operations a project leader has in the exception pool. Whatever is
sent is made up and holds no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit, TaskMembership
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.rulings import AnnotationArbitrationVote
from tests.support.annotation_list import ok_data
from tests.support.annotation_workspace import part_path
from tests.support.annotation_writes import STARTED
from tests.support.arbitration import RULED_AT, arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.history import add_slot_on
from tests.support.review_floor import Floor
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import ENTITIES, RELATIONS, Court, span

__all__ = [
    "ANN",
    "BOB",
    "RELATION",
    "ROME",
    "answered",
    "leave_open",
    "FRAME",
    "ITEM",
    "MARKED",
    "ITEMS",
    "NOBODYS_EXCEPTION",
    "OPERATIONS",
    "RESOLUTION",
    "Leader",
    "call",
    "leader_of",
    "leave_resolved",
    "resolution_body",
]

FRAME = "getExceptionWorkspace"
ITEMS = "listExceptionItems"
ITEM = "getExceptionItem"
RESOLUTION = "updateExceptionResolution"
OPERATIONS = (FRAME, ITEMS, ITEM, RESOLUTION)
"""What a project leader can do with the exceptions of a task, by ``operationId``."""

NOBODYS_EXCEPTION = uuid.UUID(int=1517)
"""An item that does not exist."""

_PARTS: Mapping[str, str] = {
    FRAME: "exception-workspace",
    ITEMS: "exception-items",
    ITEM: "exception-items/{item}",
    RESOLUTION: "exception-items/{item}/exception-resolution",
}


def resolution_body(
    action: str = "annotator", resolution_revision: int = 0, *, reason: str = "", **changes: Any
) -> dict[str, Any]:
    """Return the body that resolves an item."""
    return {
        "resolutionRevision": resolution_revision,
        "action": action,
        "reason": reason,
        "customAnswer": None,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
    } | {"leadTimeMs" if name == "lead_time_ms" else name: value for name, value in changes.items()}


async def call(
    browser: Browser,
    task_id: uuid.UUID | str,
    operation: str,
    *,
    item: object = NOBODYS_EXCEPTION,
    role: str = "project_leader",
    content: Any = None,
    csrf: bool = True,
    locale: str = "en",
    **params: Any,
) -> httpx.Response:
    """Send an operation for the dry run, or for what ``params`` say; ``None`` leaves one out.

    Args:
        browser: Who asks.
        task_id: The task.
        operation: One of ``OPERATIONS``.
        item: The item, for the two that name one.
        role: The acting role in the path.
        content: The body of a resolution: raw bytes, or what is sent as JSON; without one the
            annotator's side is taken.
        csrf: Whether the CSRF header is sent.
        locale: The language of the page.
        **params: The query.
    """
    query = {"runType": "dry_run"} | params
    more: dict[str, Any] = {}
    sent_headers = {"Accept-Language": locale}
    writes = operation == RESOLUTION
    if writes:
        body = resolution_body() if content is None else content
        more["content"] = json.dumps(body) if isinstance(body, dict) else body
        sent_headers["Content-Type"] = "application/json"
    return await browser.request(
        "PUT" if writes else "GET",
        part_path(task_id, _PARTS[operation].format(item=item), role),
        csrf=csrf and writes,
        params={name: value for name, value in query.items() if value is not None},
        headers=sent_headers,
        **more,
    )


ANN, BOB, ROME = span("Ann"), span("Bob"), span("Rome")
RELATION = {
    "subject": {"text": "Ann", "start": 0, "end": 3},
    "relation": {"text": "met", "start": 4, "end": 7},
    "object": {"text": "Bob", "start": 8, "end": 11},
}


def answered(kind: str, value: Any, *, bypassed: bool = False) -> dict[str, Any]:
    """Return the answer to one output type as it is sent."""
    return {"outputType": kind, "value": value, "bypassed": bypassed, "bypassReason": ""}


MARKED = (
    answered(ENTITIES, {"spans": [ANN, BOB]}),
    answered(RELATIONS, {"triples": [RELATION]}),
)
"""Two entities and the relation between them, as ``marked_court`` takes an answer."""


async def leave_open(where: Court, unit: uuid.UUID, *left: int) -> None:
    """Rule on every item of a unit: neither side of those in ``left``, the annotator's else."""
    told = await where.arbiter.unit(unit)
    items = [
        ruled(each["outputType"], each["itemKey"], "neither" if at in left else "annotator")
        for at, each in enumerate(told["arbitration"]["items"])
    ]
    for each in items:
        each["reason"] = "neither fits" if each["choice"] == "neither" else ""
    ok_data(
        await where.arbiter.ask(
            ARBITRATION,
            unit=unit,
            content=arbitration_body(items, told["reviewRevision"]),
        )
    )


@dataclass(frozen=True)
class Leader:
    """A signed-in project leader of a floor, who reads and resolves through the real routes."""

    floor: Floor
    browser: Browser

    async def ask(self, operation: str, **how: Any) -> httpx.Response:
        """Send an operation for the floor's stage; ``how`` is that of ``call``."""
        how = {"runType": self.floor.kind} | how
        return await call(self.browser, self.floor.ready.id, operation, **how)

    async def user_id(self) -> uuid.UUID:
        """Return his account."""
        member, db = TaskMembership, self.floor.db
        found = await db.scalar(
            select(member.user_id).where(
                member.task_id == self.floor.ready.id, member.task_role == "project_leader"
            )
        )
        await db.commit()
        assert found is not None
        return found

    async def owes(self, unit: uuid.UUID) -> uuid.UUID:
        """Give him a slot of the item a unit is on, to annotate himself; return the slot."""
        user = await self.user_id()
        db, member = self.floor.db, TaskMembership
        own = await db.scalar(
            select(member.id).where(
                member.task_id == self.floor.ready.id,
                member.user_id == user,
                member.task_role == "annotator",
            )
        )
        await db.commit()
        return await add_slot_on(db, unit, own or await self.floor.join(user, "annotator"))

    async def frame(self, **how: Any) -> dict[str, Any]:
        """Return the frame."""
        return ok_data(await self.ask(FRAME, **how))

    async def rows(self, **how: Any) -> list[dict[str, Any]]:
        """Return the rows of the list, a hundred at most."""
        rows: list[dict[str, Any]] = ok_data(await self.ask(ITEMS, **{"limit": 100} | how))["items"]
        return rows

    async def ids(self, unit: uuid.UUID | None = None) -> list[str]:
        """Return the exceptions in the list's order, of one unit or of all."""
        return [
            each["exceptionId"]
            for each in await self.rows()
            if unit is None or each["unitId"] == str(unit)
        ]

    async def item(self, item: object, **how: Any) -> dict[str, Any]:
        """Return one item."""
        return ok_data(await self.ask(ITEM, item=item, **how))


def leader_of(floor: Floor) -> Leader:
    """Return the project leader who made the task."""
    return Leader(floor, floor.ready.leader)


async def leave_resolved(
    db: AsyncSession, unit_id: uuid.UUID, *numbers: int, action: str = "annotator"
) -> None:
    """Write that these items of a unit, from 1, were resolved with one confirmation; commit.

    Nothing is checked and nothing else is left of it: no final answer and no history. The unit is
    settled when no item is open any more. It is for tests of what follows from a resolution; what
    makes one is ``updateExceptionResolution``.
    """
    vote, resolution = AnnotationArbitrationVote, AnnotationExceptionResolution
    votes = list(
        await db.scalars(select(vote).where(vote.assignment_id == unit_id).order_by(vote.item_no))
    )
    of_unit = resolution.assignment_id == unit_id
    before = await db.scalar(select(func.max(resolution.batch_no)).where(of_unit)) or 0
    db.add_all(
        resolution(
            task_id=votes[0].task_id,
            run_id=votes[0].run_id,
            assignment_id=unit_id,
            vote_id=votes[number - 1].id,
            batch_no=before + 1,
            action=action,
            reason="",
            custom_answer={"value": None, "bypassed": True}
            if action == "custom" and number == numbers[0]
            else None,
            request_digest="0" * 64,
            resolved_by_membership_id=votes[0].ruled_by_membership_id,
            resolved_at=RULED_AT,
        )
        for number in numbers
    )
    await db.flush()
    done = set(await db.scalars(select(resolution.vote_id).where(of_unit)))
    if all(each.choice != "neither" or each.id in done for each in votes):
        unit = AnnotationReviewUnit
        await db.execute(
            update(unit).where(unit.assignment_id == unit_id).values(settled_at=RULED_AT)
        )
    await db.commit()
