"""Ruling on what nobody can arbitrate, as the project leader, through the real routes (#1259).

``call`` sends one of ``OPERATIONS`` the way the task's detail does. The rulings are made up and
hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping
from typing import Any

import httpx

from tests.support.annotation_workspace import part_path
from tests.support.arbitration import arbitration_body
from tests.support.browser import Browser

__all__ = ["NOBODYS_UNIT", "OPERATIONS", "POOL", "RULE", "RULINGS", "UNIT", "call"]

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
