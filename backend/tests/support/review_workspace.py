"""Reading and writing review units through the real routes (spec 04-02, #1228).

``call`` sends one of the five operations a reviewer has in the workspace. The decisions are made
up and hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

import httpx

from tests.support.annotation_workspace import part_path
from tests.support.browser import Browser

__all__ = [
    "DRAFT",
    "FILE",
    "FRAME",
    "MARK",
    "NOBODYS_UNIT",
    "OPERATIONS",
    "UNIT",
    "UNITS",
    "call",
    "decision",
    "draft_body",
]

FRAME = "getReviewWorkspace"
UNITS = "listReviewWorkspaceUnits"
UNIT = "getReviewWorkspaceUnit"
DRAFT = "updateReviewDraft"
FILE = "getReviewGuidelineFile"
OPERATIONS = (FRAME, UNITS, UNIT, DRAFT, FILE)
"""What a reviewer can do with review units, by ``operationId``."""

NOBODYS_UNIT = uuid.UUID(int=1228)
"""A unit that does not exist."""

MARK = "a" * 64
"""A mark of the right form that no answer has."""

_PARTS: Mapping[str, str] = {
    FRAME: "review-workspace",
    UNITS: "review-workspace-units",
    UNIT: "review-workspace-units/{unit}",
    DRAFT: "review-workspace-units/{unit}/review-draft",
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
        content: The body of ``DRAFT``: raw bytes, or what is sent as JSON; without one no
            decision is saved.
        csrf: Whether the CSRF header is sent.
        locale: The language of the page.
        **params: The query.
    """
    part = _PARTS[operation].format(unit=unit, group=group, index=index)
    query = {"runType": "dry_run"} | params
    more: dict[str, Any] = {}
    headers = {"Accept-Language": locale}
    if operation == DRAFT:
        body = draft_body() if content is None else content
        more["content"] = json.dumps(body) if isinstance(body, dict) else body
        headers["Content-Type"] = "application/json"
    return await browser.request(
        "PUT" if operation == DRAFT else "GET",
        part_path(task_id, part, role),
        csrf=csrf and operation == DRAFT,
        params={name: value for name, value in query.items() if value is not None},
        headers=headers,
        **more,
    )
