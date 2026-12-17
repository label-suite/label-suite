"""Requests of the guideline, sampling and review sections (schemas layer; api-contract.md).

Each request is the whole of one section, camelCase only, with every undeclared field
refused (``422``). Checks against the stored task (a kept attachment that does not exist,
a sample beyond the dataset, a reviewer who is not an active reviewer of the task) are
rules, not schema, so they answer ``400`` with paths and codes only.
"""

from pydantic import StrictBool, StrictInt, StrictStr

from app.core.schemas import RequestModel
from app.modules.task.schemas.settings import Revision

__all__ = ["TaskGuidelineFields"]


class TaskGuidelineFields(RequestModel):
    """The ``payload`` part of a guideline save: both groups' text and kept attachments.

    Attributes:
        revision: The ``revision`` last read.
        annotator_guideline_text: The annotator group's text; empty means none.
        reviewer_guideline_text: The reviewer group's text; empty means none.
        kept_annotator_attachments: The current version's annotator attachments to keep,
            by index, in their new order; the new attachments follow them.
        kept_reviewer_attachments: The same for the reviewer group.
        force_guideline: Whether the guideline is shown before annotating starts.
    """

    revision: Revision
    annotator_guideline_text: StrictStr
    reviewer_guideline_text: StrictStr
    kept_annotator_attachments: list[StrictInt]
    kept_reviewer_attachments: list[StrictInt]
    force_guideline: StrictBool
