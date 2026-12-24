"""Whether an annotator has to read the instructions first (spec 04-02 §指引閘門; design D3).

It decides only what the page shows, not what the annotator may do: nothing is refused to somebody
who has not confirmed. Why it is not asked is never told, because one of the reasons is that only
the reviewers have instructions.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

__all__ = ["AnnotatorGuideline", "confirmation_required"]


@dataclass(frozen=True, slots=True)
class AnnotatorGuideline:
    """What a run was published with for its annotators, as one account reads it.

    Attributes:
        version_id: The guideline version the run keeps.
        forced: Whether the task demands reading it first, by now.
        text: The instructions; empty without any.
        assets: The annotators' attachments, in upload order: object key, file name, media type
            and size of each.
        confirmed: Whether this account has confirmed this version.
    """

    version_id: uuid.UUID
    forced: bool
    text: str = field(repr=False)
    assets: Sequence[Mapping[str, Any]] = field(repr=False)
    confirmed: bool


def confirmation_required(guideline: AnnotatorGuideline | None) -> bool:
    """Return whether the account has to confirm having read the guideline.

    Args:
        guideline: The guideline of the run; ``None`` for somebody without any item of it.
    """
    if guideline is None or not guideline.forced or guideline.confirmed:
        return False
    return bool(guideline.text.strip() or guideline.assets)
