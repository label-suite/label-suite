"""What the leak scan sends to decide on an annotation: a review, a ruling and a resolution.

Each is one nobody can have sent, so that nothing is written; what is refused is scanned like
everything else (``leak_calls``). The content is made up and holds no ground-truth answer.
"""

from typing import Any

from tests.support.arbitration import arbitration_body, ruled
from tests.support.exceptions import resolution_body
from tests.support.review_workspace import review_body, reviewed

__all__ = ["decisions", "resolution", "review", "ruling"]


async def decisions(_target: object) -> dict[str, Any]:
    """Save a decision with a revision nobody has."""
    decided = {"outputType": "single_label", "decision": "bypass", "reason": "CANARY"}
    return {
        "params": {"runType": "dry_run"},
        "json": {
            "revision": "none",
            "decisions": [decided | {"edited": False, "answerMark": "a" * 64}],
        },
    }


async def review(_target: object) -> dict[str, Any]:
    """Send a review of an answer nobody submitted, so that nobody's review is written."""
    sent = reviewed(chosen="modify", reason="CANARY")
    return {"params": {"runType": "dry_run"}, "json": review_body([sent])}


async def ruling(_target: object) -> dict[str, Any]:
    """Rule on an item no unit has, so that nobody's ruling is written."""
    sent = ruled(item_key="CANARY", reason="CANARY")
    return {"params": {"runType": "dry_run"}, "json": arbitration_body([sent])}


async def resolution(_target: object) -> dict[str, Any]:
    """Resolve an item nobody left, so that nothing is resolved."""
    return {
        "params": {"runType": "dry_run"},
        "json": resolution_body("exclude", reason="CANARY"),
    }
