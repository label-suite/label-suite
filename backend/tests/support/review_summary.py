"""Reading what a reviewer is told of a whole task through the real routes (spec 04-01, #1479)."""

import uuid
from collections.abc import Mapping
from typing import Any

import httpx

from tests.support.annotation_list import acting_path, ok_data
from tests.support.browser import Browser
from tests.support.review_workspace import Reviewer

__all__ = ["NEXT", "OPERATIONS", "SUMMARY", "UNSUBMITTED", "ask", "told"]

SUMMARY = "getReviewSummary"
UNSUBMITTED = "listUnsubmittedItems"
NEXT = "getNextReviewUnit"
OPERATIONS = (SUMMARY, UNSUBMITTED, NEXT)
"""What a reviewer reads of the whole task, by ``operationId``."""

_PARTS: Mapping[str, str] = {
    SUMMARY: "review-summary",
    UNSUBMITTED: "unsubmitted-items",
    NEXT: "next-review-unit",
}


async def ask(
    browser: Browser,
    task_id: uuid.UUID | str,
    operation: str = SUMMARY,
    *,
    role: str = "reviewer",
    locale: str = "en",
    **params: Any,
) -> httpx.Response:
    """Send one of the three for the dry run, or for what ``params`` say; ``None`` leaves it out."""
    query = {"runType": "dry_run"} | params
    return await browser.request(
        "GET",
        acting_path(task_id, role, _PARTS[operation]),
        params={name: value for name, value in query.items() if value is not None},
        headers={"Accept-Language": locale},
    )


async def told(who: Reviewer, operation: str = SUMMARY, **how: Any) -> dict[str, Any]:
    """Return what a reviewer is told of his floor's stage; ``how`` is that of ``ask``."""
    how = {"runType": who.floor.kind} | how
    return ok_data(await ask(who.browser, who.floor.ready.id, operation, **how))
