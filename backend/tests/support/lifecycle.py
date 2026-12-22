"""Sending the three lifecycle actions of a task (spec task-lifecycle; #1147).

``ACTIONS`` holds each action as a sender with a body that is well formed for the first round
of the first cycle, so a test can go through all three. The texts are plainly made up and
hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from functools import partial
from typing import Any

import httpx

from tests.support.browser import Browser

__all__ = [
    "ACTIONS",
    "RETRY",
    "Send",
    "closure",
    "closure_path",
    "retry_path",
    "send_closure",
    "send_retry",
]

RETRY: Mapping[str, Any] = {"cycleNo": 1, "roundNo": 1}
"""The body that retries the computation of R1 of the first cycle."""


def closure_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskCycleClosure``."""
    return f"/api/v1/tasks/{task_id}/task-cycle-closures"


def retry_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskIaaRetry``."""
    return f"/api/v1/tasks/{task_id}/task-iaa-retries"


def closure(
    kind: str = "returned_to_draft", *, cycle: int = 1, latest: int = 1, reason: str = ""
) -> dict[str, Any]:
    """Return the body that closes cycle ``cycle`` while its latest round is ``latest``."""
    return {"kind": kind, "cycleNo": cycle, "roundNo": latest, "reason": reason}


async def send_closure(
    browser: Browser, task_id: uuid.UUID | str, body: object, *, csrf: bool = True
) -> httpx.Response:
    """Send ``createTaskCycleClosure`` through the real route, in English."""
    headers = {"Accept-Language": "en"}
    return await browser.request(
        "POST", closure_path(task_id), csrf=csrf, json=body, headers=headers
    )


async def send_retry(
    browser: Browser, task_id: uuid.UUID | str, body: object = RETRY, *, csrf: bool = True
) -> httpx.Response:
    """Send ``createTaskIaaRetry`` through the real route, in English."""
    headers = {"Accept-Language": "en"}
    return await browser.request("POST", retry_path(task_id), csrf=csrf, json=body, headers=headers)


Send = Callable[..., Awaitable[httpx.Response]]

ACTIONS: Mapping[str, Send] = {
    "return": partial(send_closure, body=closure()),
    "complete": partial(send_closure, body=closure("completed")),
    "retry": send_retry,
}
"""The three actions, each called with a browser and a task."""
