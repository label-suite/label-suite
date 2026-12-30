"""Reading and resolving what an arbiter took neither side of, through the real routes (#1517).

``call`` sends one of the four operations a project leader has in the exception pool. Whatever is
sent is made up and holds no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping
from typing import Any

import httpx

from tests.support.annotation_workspace import part_path
from tests.support.annotation_writes import STARTED
from tests.support.browser import Browser

__all__ = [
    "FRAME",
    "ITEM",
    "ITEMS",
    "NOBODYS_EXCEPTION",
    "OPERATIONS",
    "RESOLUTION",
    "call",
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
