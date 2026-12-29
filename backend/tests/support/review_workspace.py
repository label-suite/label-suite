"""Reading and writing review units through the real routes (spec 04-02, #1228).

``call`` sends one of the seven operations a reviewer has in the workspace, and ``Reviewer`` is one
who is signed in to a run of ``review_floor``. The decisions are made
up and hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.passwords import PasswordHasher
from app.modules.account.models import User
from app.modules.task.models import TaskMembership
from tests.factories.accounts import PLAIN
from tests.support.annotation_list import ok_data
from tests.support.annotation_workspace import part_path
from tests.support.annotation_writes import STARTED, label
from tests.support.arbitration import arbitration_body
from tests.support.browser import Browser
from tests.support.history import add_person, add_slot_on, submit_slot
from tests.support.review_floor import Floor

__all__ = [
    "ARBITRATION",
    "DRAFT",
    "FILE",
    "FRAME",
    "MARK",
    "NOBODYS_UNIT",
    "NOT_REVIEWED",
    "OPERATIONS",
    "UNIT",
    "UNITS",
    "SUBMISSION",
    "Reviewer",
    "as_reviewer",
    "call",
    "rename",
    "decision",
    "draft_body",
    "review_body",
    "reviewed",
]

FRAME = "getReviewWorkspace"
UNITS = "listReviewWorkspaceUnits"
UNIT = "getReviewWorkspaceUnit"
DRAFT = "updateReviewDraft"
FILE = "getReviewGuidelineFile"
SUBMISSION = "updateReviewSubmission"
ARBITRATION = "updateReviewArbitration"
OPERATIONS = (FRAME, UNITS, UNIT, DRAFT, SUBMISSION, ARBITRATION, FILE)
"""What a reviewer can do with review units, by ``operationId``."""

NOBODYS_UNIT = uuid.UUID(int=1228)
"""A unit that does not exist."""

MARK = "a" * 64
"""A mark of the right form that no answer has."""

NOT_REVIEWED = "0"
"""The ``reviewRevision`` of a unit nobody has sent a review of."""

_PARTS: Mapping[str, str] = {
    FRAME: "review-workspace",
    UNITS: "review-workspace-units",
    UNIT: "review-workspace-units/{unit}",
    DRAFT: "review-workspace-units/{unit}/review-draft",
    SUBMISSION: "review-workspace-units/{unit}/review-submission",
    ARBITRATION: "review-workspace-units/{unit}/review-arbitration",
    FILE: "review-guideline-files/{group}/{index}",
}


def decision(
    output_type: str = "single_label",
    chosen: str = "accept",
    *,
    reason: str = "",
    edited: bool = False,
    mark: str = MARK,
) -> dict[str, Any]:
    """Return one decision as it is sent."""
    return {
        "outputType": output_type,
        "decision": chosen,
        "reason": reason,
        "edited": edited,
        "answerMark": mark,
    }


def draft_body(decisions: Sequence[dict[str, Any]] = (), revision: str = "none") -> dict[str, Any]:
    """Return the body that saves these decisions."""
    return {"revision": revision, "decisions": list(decisions)}


def reviewed(
    answer: Mapping[str, Any] | None = None, chosen: str | None = "accept", *, reason: str = ""
) -> dict[str, Any]:
    """Return an output type with its decision as it is sent, on ``answer`` or a made-up label."""
    return {"decision": chosen, "reason": reason, **(label() if answer is None else answer)}


def review_body(
    outputs: Sequence[dict[str, Any]] | None = None,
    answer_revision: str = MARK,
    review_revision: str = NOT_REVIEWED,
    **changes: Any,
) -> dict[str, Any]:
    """Return the body that sends this review."""
    return {
        "answerRevision": answer_revision,
        "reviewRevision": review_revision,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
        "outputs": [reviewed()] if outputs is None else list(outputs),
    } | changes


_EMPTY: Mapping[str, Callable[[], dict[str, Any]]] = {
    DRAFT: draft_body,
    SUBMISSION: review_body,
    ARBITRATION: arbitration_body,
}
"""The writes, each with a body it can read."""


async def call(
    browser: Browser,
    task_id: uuid.UUID | str,
    operation: str,
    *,
    unit: object = NOBODYS_UNIT,
    group: str = "annotator",
    index: object = 0,
    role: str = "reviewer",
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
        unit: The unit, for the two that name one.
        group: The group of instructions, for ``FILE``.
        index: The file's place in it.
        role: The acting role in the path.
        content: The body of a write: raw bytes, or what is sent as JSON; without one no decision
            is saved, everything is accepted, and one made-up item is ruled on.
        csrf: Whether the CSRF header is sent.
        locale: The language of the page.
        **params: The query.
    """
    part = _PARTS[operation].format(unit=unit, group=group, index=index)
    query = {"runType": "dry_run"} | params
    more: dict[str, Any] = {}
    headers = {"Accept-Language": locale}
    empty = _EMPTY.get(operation)
    writes = empty is not None
    if empty is not None:
        body = empty() if content is None else content
        more["content"] = json.dumps(body) if isinstance(body, dict) else body
        headers["Content-Type"] = "application/json"
    return await browser.request(
        "PUT" if writes else "GET",
        part_path(task_id, part, role),
        csrf=csrf and writes,
        params={name: value for name, value in query.items() if value is not None},
        headers=headers,
        **more,
    )


@dataclass(frozen=True)
class Reviewer:
    """A signed-in reviewer of a floor, who reads and saves through the real routes."""

    floor: Floor
    browser: Browser
    member: uuid.UUID
    user_id: uuid.UUID

    async def ask(self, operation: str, **how: Any) -> httpx.Response:
        """Send an operation for the floor's stage; ``how`` is that of ``call``."""
        how = {"runType": self.floor.kind} | how
        return await call(self.browser, self.floor.ready.id, operation, **how)

    async def frame(
        self, item: object = None, annotator: object = None, **how: Any
    ) -> dict[str, Any]:
        """Return the frame for an address with this item and this annotator."""
        named = {"datasetItemId": item, "annotatorId": annotator}
        return ok_data(await self.ask(FRAME, **named, **how))

    async def column(self, **how: Any) -> dict[str, Any]:
        """Return a page of the left column."""
        return ok_data(await self.ask(UNITS, **how))

    async def unit(self, unit: object, **how: Any) -> dict[str, Any]:
        """Return one unit."""
        return ok_data(await self.ask(UNIT, unit=unit, **how))

    async def save(
        self, unit: object, *decisions: dict[str, Any], revision: str, **how: Any
    ) -> httpx.Response:
        """Save these decisions on a unit."""
        return await self.ask(DRAFT, unit=unit, content=draft_body(decisions, revision), **how)

    async def owes(self, slot: uuid.UUID, status: str | None = None) -> uuid.UUID:
        """Give the reviewer a slot of the item ``slot`` is on, to annotate himself.

        Without ``status`` nobody began it; ``saved`` leaves a draft and ``submitted`` an answer.
        """
        db, task_id = self.floor.db, self.floor.ready.id
        own = await db.scalar(
            select(TaskMembership.id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.user_id == self.user_id,
                TaskMembership.task_role == "annotator",
            )
        )
        if own is None:
            own = (await add_person(db, task_id, "annotator", user_id=self.user_id)).membership_id
        added = await add_slot_on(db, slot, own)
        if status is not None:
            await submit_slot(db, added, status=status)
        return added


async def as_reviewer(client: httpx.AsyncClient, floor: Floor, member: uuid.UUID) -> Reviewer:
    """Sign a reviewer of the floor in."""
    user = await floor.db.get_one(User, await floor.user_of(member))
    user.hashed_password = await PasswordHasher().hash(PLAIN)
    await floor.db.commit()
    browser = Browser(client)
    assert (await browser.sign_in(user.email)).status_code == 201
    return Reviewer(floor, browser, member, user.id)


async def rename(db: AsyncSession, member: uuid.UUID, name: str) -> None:
    """Give the account of a membership this name, and commit."""
    owner = select(TaskMembership.user_id).where(TaskMembership.id == member)
    await db.execute(update(User).where(User.id == owner.scalar_subquery()).values(name=name))
    await db.commit()
