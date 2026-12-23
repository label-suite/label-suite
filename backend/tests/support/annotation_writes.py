"""Saving and submitting answers through the real routes (annotation-submission).

``write_body`` is a request that is refused for nothing but what a test changes in it. The
answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Sequence
from typing import Any, Literal

import httpx

from app.modules.task.answer_revision import encode
from tests.support.annotation_workspace import QUEUE, part_path
from tests.support.browser import Browser

__all__ = [
    "ACTIONS",
    "NOBODYS",
    "STARTED",
    "Action",
    "output",
    "put",
    "send_write",
    "write_body",
    "write_path",
]

type Action = Literal["draft", "submission"]
ACTIONS: tuple[Action, ...] = ("draft", "submission")

STARTED = "2026-12-24T01:00:00.000Z"
"""When every item was opened, unless a test says otherwise."""

NOBODYS = encode(uuid.UUID(int=1317), None, 0)
"""A revision of the right form for a slot that does not exist."""


def write_path(
    task_id: uuid.UUID | str, item: object, action: Action, role: str = "annotator"
) -> str:
    """Return the path of a write of an item's answer."""
    return part_path(task_id, f"{QUEUE}/{item}/annotation-{action}", role)


def output(
    kind: str, value: object = None, *, bypassed: bool = False, reason: str = ""
) -> dict[str, Any]:
    """Return the answer to one output type; without a value it is not begun."""
    return {"outputType": kind, "value": value, "bypassed": bypassed, "bypassReason": reason}


def write_body(
    outputs: Sequence[dict[str, Any]] = (), revision: str = NOBODYS, **changes: Any
) -> dict[str, Any]:
    """Return the body of a write."""
    return {
        "revision": revision,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
        "outputs": list(outputs),
    } | changes


async def put(browser: Browser, path: str, content: Any, *, csrf: bool = True) -> httpx.Response:
    """Send raw ``content`` as the JSON body of a write for the dry run."""
    return await browser.request(
        "PUT",
        path,
        csrf=csrf,
        params={"runType": "dry_run"},
        content=content,
        headers={"Content-Type": "application/json", "Accept-Language": "en"},
    )


async def send_write(
    browser: Browser, task_id: uuid.UUID, item: object, action: Action, body: dict[str, Any]
) -> httpx.Response:
    """Send one write for the dry run."""
    return await put(browser, write_path(task_id, item, action), json.dumps(body))
