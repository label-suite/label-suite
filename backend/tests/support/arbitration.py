"""Ruling on disputes through the real route (spec 04-02 §仲裁版面, #1350).

The rulings are made up and hold no ground-truth answer (Hard Rule 6).
"""

from collections.abc import Sequence
from typing import Any

from tests.support.annotation_writes import STARTED

__all__ = ["arbitration_body", "ruled"]


def ruled(
    output_type: str = "single_label",
    item_key: str = "whole",
    choice: str | None = "reviewer",
    *,
    reason: str = "",
    **changes: Any,
) -> dict[str, Any]:
    """Return the ruling on one item as it is sent."""
    return {
        "outputType": output_type,
        "itemKey": item_key,
        "choice": choice,
        "reason": reason,
    } | changes


def arbitration_body(
    items: Sequence[dict[str, Any]] | None = None, review_revision: str = "1", **changes: Any
) -> dict[str, Any]:
    """Return the body that sends these rulings."""
    return {
        "reviewRevision": review_revision,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
        "items": [ruled()] if items is None else list(items),
    } | changes
