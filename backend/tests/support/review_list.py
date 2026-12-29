"""Reading a reviewer's list through the real routes (spec 04-01, #1478)."""

import uuid
from collections.abc import Mapping, Sequence
from typing import Any

import httpx
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from tests.support.annotation_list import acting_path, ok_data, set_config
from tests.support.browser import Browser
from tests.support.frozen_settings import default_fragments
from tests.support.history import add_person, add_slot_on, submit_slot
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer, as_reviewer

__all__ = [
    "ITEM",
    "OPERATIONS",
    "UNITS",
    "ZONE",
    "another",
    "ask",
    "leave_the_roster",
    "listed",
    "make_arbiter",
    "own_floor",
    "spans",
    "stored",
    "triples",
    "units_of",
    "whole_list",
]

UNITS = "listReviewUnits"
ITEM = "getReviewItem"
OPERATIONS = (UNITS, ITEM)
"""What a reviewer reads for his list, by ``operationId``."""

ZONE = "Asia/Taipei"
_PARTS: Mapping[str, str] = {UNITS: "review-units", ITEM: "review-items/{item}"}


async def ask(
    browser: Browser,
    task_id: uuid.UUID | str,
    operation: str = UNITS,
    *,
    item: object = uuid.UUID(int=1478),
    role: str = "reviewer",
    locale: str = "en",
    **params: Any,
) -> httpx.Response:
    """Send one of the two for the dry run, or for what ``params`` say; ``None`` leaves one out."""
    query = {"runType": "dry_run"} | params
    return await browser.request(
        "GET",
        acting_path(task_id, role, _PARTS[operation].format(item=item)),
        params={name: value for name, value in query.items() if value is not None},
        headers={"Accept-Language": locale},
    )


async def listed(who: Reviewer, **how: Any) -> dict[str, Any]:
    """Return a page of a reviewer's list for his floor's stage; ``how`` is that of ``ask``."""
    how = {"runType": who.floor.kind} | how
    return ok_data(await ask(who.browser, who.floor.ready.id, **how))


async def whole_list(who: Reviewer, *, limit: int = 20, **how: Any) -> list[dict[str, Any]]:
    """Return the rows of every page, one after the other; the totals have to agree."""
    rows: list[dict[str, Any]] = []
    while True:
        page = await listed(who, limit=limit, offset=len(rows), **how)
        rows += page["items"]
        if not page["hasMore"]:
            assert page["total"] == len(rows)
            return rows


def units_of(rows: list[dict[str, Any]]) -> list[uuid.UUID]:
    """Return the units of some rows."""
    return [uuid.UUID(row["unitId"]) for row in rows]


async def another(
    floor: Floor,
    slot: uuid.UUID,
    name: str,
    reviewer: uuid.UUID | None,
    *,
    status: str = "submitted",
    outputs: Sequence[dict[str, Any]] = (),
) -> tuple[uuid.UUID, uuid.UUID]:
    """Let somebody else answer the item of ``slot`` too; return the slot and the membership.

    Args:
        floor: The run.
        slot: A slot of the item.
        name: What the annotator is called.
        reviewer: Whose the unit is, or ``None`` for nobody's; without a submission there is none.
        status: How far the annotation is.
        outputs: What was answered, as it is stored.
    """
    person = await add_person(floor.db, floor.ready.id, "annotator", name)
    added = await add_slot_on(floor.db, slot, person.membership_id)
    await submit_slot(floor.db, added, status=status, outputs=outputs)
    if status == "submitted":
        await give_unit(floor.db, added, reviewer)
    return added, person.membership_id


async def leave_the_roster(floor: Floor, member: uuid.UUID) -> None:
    """Take a reviewer off the roster, as the settings do; he stays a member."""
    roster = TaskReviewerRosterMember
    await floor.db.execute(delete(roster).where(roster.reviewer_membership_id == member))
    await floor.db.commit()


async def make_arbiter(floor: Floor, member: uuid.UUID) -> None:
    """Let a reviewer who is on the roster arbitrate from now on."""
    roster = TaskReviewerRosterMember
    changed = await floor.db.execute(
        update(roster)
        .where(roster.reviewer_membership_id == member)
        .values(can_arbitrate=True)
        .returning(roster.reviewer_membership_id)
    )
    assert changed.scalars().all() == [member]
    await floor.db.commit()


def stored(
    kind: str, value: object = None, *, bypassed: bool = False, reason: str = ""
) -> dict[str, Any]:
    """Return an answer to one output type as it is stored."""
    return {"kind": kind, "value": value, "bypassed": bypassed, "bypass_reason": reason}


def spans(*parts: tuple[str, str]) -> dict[str, Any]:
    """Return the value of some marked words, each with its type."""
    return {"spans": [{"text": text, "label": label} for text, label in parts]}


def triples(*parts: tuple[str, ...]) -> dict[str, Any]:
    """Return the value of some relations: subject, relation, object and a type if there is one."""
    found = []
    for subject, relation, object_, *kind in parts:
        words = {"subject": subject, "relation": relation, "object": object_}
        made: dict[str, Any] = {name: {"text": text} for name, text in words.items()}
        found.append(made | ({"type": kind[0]} if kind else {}))
    return {"triples": found}


async def own_floor(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *outputs: str,
    slots: int = 1,
    settings: Mapping[str, Mapping[str, Any]] | None = None,
    **how: Any,
) -> Reviewer:
    """Return a reviewer of a run whose items are answered with ``another``.

    Args:
        client: The test client.
        db: The test session; committed.
        *outputs: The output types of the task.
        slots: How many items; ``floor.slots`` has an open slot of each, which stays open.
        settings: What is not as the platform offers it, by output type; one that is unknown to
            the shipped catalog needs all of them.
        **how: More for ``add_floor``.
    """
    how = dict[str, Any](reviewers=2, kind="dry_run") | how
    floor = await add_floor(client, db, slots=slots, **how)
    changed = settings or {}
    configs = {
        key: {
            **(default_fragments(key)[key] if OUTPUT_TYPE_CATALOG.is_known(key) else {}),
            **changed.get(key, {}),
        }
        for key in outputs
    }
    await set_config(db, floor.ready.id, outputs=[*outputs], output_configs=configs)
    return await as_reviewer(client, floor, floor.reviewers[0])
