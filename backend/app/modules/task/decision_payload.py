"""What is stored of the decisions a reviewer has not sent (annotation-review-unit D4).

The structure is that of the data table dictionary (§``annotation_review_draft``). Every decision
has the mark of the answer it was made on (``answer_diff.answer_mark``), so that one on an answer
that changed since is not given back. The correction of an answer is never stored. Pure functions;
only ``repository/review_drafts.py`` reads and writes the table.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field
from typing import Any, Literal, get_args

__all__ = [
    "NO_DRAFT",
    "Decision",
    "DraftDecision",
    "RestoredDecisions",
    "build",
    "draft_revision",
    "restorable",
]

NO_DRAFT = "none"
"""The revision while there is no draft."""

Decision = Literal["accept", "modify", "bypass"]
"""What can be decided on the answer to one output type."""


@dataclass(frozen=True, slots=True)
class DraftDecision:
    """One decision.

    Attributes:
        output_key: The output type.
        decision: What was decided.
        reason: Why; an empty text without one.
        edited: Whether the correction differed from the annotation.
        answer_mark: The mark of the answer it was made on.
    """

    output_key: str
    decision: Decision
    reason: str = field(repr=False)
    edited: bool
    answer_mark: str


@dataclass(frozen=True, slots=True)
class RestoredDecisions:
    """What of a draft can be given back.

    Attributes:
        decisions: Those on an answer that is still the same, as they were stored.
        outdated_count: How many were made on an answer that has changed.
    """

    decisions: tuple[DraftDecision, ...]
    outdated_count: int


_TYPES: Mapping[str, type] = {
    "output_key": str,
    "decision": str,
    "reason": str,
    "edited": bool,
    "answer_mark": str,
}


def draft_revision(draft_id: uuid.UUID, version: int) -> str:
    """Return the mark that says which saved draft a window has seen.

    A version alone is not enough: after the unit went to somebody else and came back, another
    draft begins at version 1, and an old window would overwrite it.
    """
    return f"{draft_id.hex}:{version}"


def build(decisions: Sequence[DraftDecision]) -> dict[str, Any]:
    """Return what is stored of these decisions, in their order."""
    return {"decisions": [asdict(decision) for decision in decisions]}


def _read(entry: object) -> DraftDecision | None:
    """Return a stored decision, or ``None`` when it is not written the way ``build`` does."""
    if not isinstance(entry, dict) or entry.keys() != _TYPES.keys():
        return None
    if not all(isinstance(entry[key], kind) for key, kind in _TYPES.items()):
        return None
    return DraftDecision(**entry) if entry["decision"] in get_args(Decision) else None


def restorable(payload: Mapping[str, Any], marks: Mapping[str, str]) -> RestoredDecisions:
    """Return what of a stored draft still holds.

    What cannot be read, or is about an output type the task does not have, is left out: it is not
    known to be outdated, and a draft is never worth a fault.

    Args:
        payload: What is stored.
        marks: The mark of each answer as it is now, by output type.
    """
    stored = payload.get("decisions")
    read = [_read(entry) for entry in stored] if isinstance(stored, list) else []
    known = [decision for decision in read if decision and decision.output_key in marks]
    kept = tuple(each for each in known if each.answer_mark == marks[each.output_key])
    return RestoredDecisions(kept, len(known) - len(kept))
