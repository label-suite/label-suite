"""Reading a reviewer's list through the real routes (spec 04-01, #1478)."""

import uuid
from collections.abc import Mapping
from typing import Any

import httpx

from tests.support.annotation_list import acting_path
from tests.support.browser import Browser

__all__ = ["ITEM", "OPERATIONS", "UNITS", "ZONE", "ask"]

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
