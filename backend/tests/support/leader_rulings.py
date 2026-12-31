"""Ruling on what nobody can arbitrate, as the project leader, through the real routes (#1259).

``call`` sends one of ``OPERATIONS`` the way the task's detail does, and ``Ruler`` is a project
leader who is signed in to a floor. The rulings are made up and
hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import update

from app.modules.task.models import TaskReviewerRosterMember
from tests.support.annotation_list import ok_data
from tests.support.annotation_workspace import part_path
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.exceptions import Leader
from tests.support.review_floor import Floor

__all__ = [
    "NOBODYS_UNIT",
    "OPERATIONS",
    "POOL",
    "RULE",
    "RULINGS",
    "UNIT",
    "Ruler",
    "call",
    "let_arbitrate",
    "ruler_of",
]

RULINGS = "listLeaderRulings"
UNIT = "getLeaderRuling"
RULE = "updateLeaderRuling"
POOL = "listFinalExceptions"
OPERATIONS = (RULINGS, UNIT, RULE, POOL)
"""What the task's detail asks for a project leader, by ``operationId``."""

NOBODYS_UNIT = uuid.UUID(int=1259)
"""A unit that does not exist."""

_PARTS: Mapping[str, str] = {
    RULINGS: "leader-rulings",
    UNIT: "leader-rulings/{unit}",
    RULE: "leader-rulings/{unit}/leader-ruling",
    POOL: "final-exceptions",
}


async def call(
    browser: Browser,
    task_id: uuid.UUID | str,
    operation: str,
    *,
    unit: object = NOBODYS_UNIT,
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
        unit: The unit, for the two that name one.
        role: The acting role in the path.
        content: The body of a ruling: raw bytes, or what is sent as JSON; without one a made-up
            item is ruled on.
        csrf: Whether the CSRF header is sent.
        locale: The language of the page.
        **params: The query.
    """
    query = {"runType": "dry_run"} | params
    more: dict[str, Any] = {}
    sent_headers = {"Accept-Language": locale}
    writes = operation == RULE
    if writes:
        body = arbitration_body() if content is None else content
        more["content"] = json.dumps(body) if isinstance(body, dict) else body
        sent_headers["Content-Type"] = "application/json"
    return await browser.request(
        "PUT" if writes else "GET",
        part_path(task_id, _PARTS[operation].format(unit=unit), role),
        csrf=csrf and writes,
        params={name: value for name, value in query.items() if value is not None},
        headers=sent_headers,
        **more,
    )


@dataclass(frozen=True)
class Ruler:
    """A signed-in project leader of a floor, who rules on what no arbiter can."""

    floor: Floor
    browser: Browser

    @property
    def leader(self) -> Leader:
        """The same person in the exception pool."""
        return Leader(self.floor, self.browser)

    async def ask(self, operation: str, **how: Any) -> httpx.Response:
        """Send one of ``OPERATIONS`` for the floor's stage; ``how`` is that of ``call``."""
        how = {"runType": self.floor.kind} | how
        return await call(self.browser, self.floor.ready.id, operation, **how)

    async def page(self, **how: Any) -> dict[str, Any]:
        """Return a page of the units he can rule on."""
        return ok_data(await self.ask(RULINGS, **how))

    async def units(self) -> list[str]:
        """Return the units he can rule on, a hundred at most."""
        return [each["unitId"] for each in (await self.page(limit=100))["items"]]

    async def unit(self, unit: object, **how: Any) -> dict[str, Any]:
        """Return one unit he can rule on."""
        return ok_data(await self.ask(UNIT, unit=unit, **how))

    async def pool(self, **how: Any) -> dict[str, Any]:
        """Return a page of the exception pool."""
        return ok_data(await self.ask(POOL, **how))

    async def body(
        self, unit: uuid.UUID, *choices: str, reason: str = "", **changes: Any
    ) -> dict[str, Any]:
        """Return the ruling the page would send of a unit as it is read now.

        Args:
            unit: The unit.
            *choices: What is chosen of each item in their order; the last one holds for the rest,
                and without any it is the reviewer's side.
            reason: Why, for every item.
            **changes: More of the body, by the name of its field.
        """
        told = await self.unit(unit)
        chosen = choices or ("reviewer",)
        items = [
            ruled(
                each["outputType"],
                each["itemKey"],
                chosen[min(at, len(chosen) - 1)],
                reason=reason,
            )
            for at, each in enumerate(told["arbitration"]["items"])
        ]
        return arbitration_body(items, told["reviewRevision"], **changes)

    async def rule(self, unit: uuid.UUID, *choices: str, **how: Any) -> dict[str, Any]:
        """Rule on a unit, which has to succeed; return the ``data``. ``how`` is of ``body``."""
        body = await self.body(unit, *choices, **how)
        return ok_data(await self.ask(RULE, unit=unit, content=body))


def ruler_of(floor: Floor) -> Ruler:
    """Return the project leader who made the task."""
    return Ruler(floor, floor.ready.leader)


async def let_arbitrate(floor: Floor, *members: uuid.UUID) -> None:
    """Let these reviewers on the roster arbitrate from now on and nobody else; commit."""
    roster = TaskReviewerRosterMember
    await floor.db.execute(
        update(roster)
        .where(roster.task_id == floor.ready.id)
        .values(can_arbitrate=roster.reviewer_membership_id.in_(members))
    )
    await floor.db.commit()
