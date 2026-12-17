"""Requests of the guideline, sampling and review sections (schemas layer; api-contract.md).

Each request is the whole of one section, camelCase only, with every undeclared field
refused (``422``). Checks against the stored task (a kept attachment that does not exist,
a sample beyond the dataset, a reviewer who is not an active reviewer of the task) are
rules, not schema, so they answer ``400`` with paths and codes only.
"""

from typing import Annotated

from pydantic import Field, StrictBool, StrictInt, StrictStr

from app.core.schemas import RequestModel
from app.modules.task.schemas.settings import Revision

__all__ = ["Int32", "TaskGuidelineFields", "TaskSamplingUpdate"]

Int32 = Annotated[StrictInt, Field(ge=-(2**31), le=2**31 - 1)]
"""A strict integer within 32 bits; the range a rule accepts is checked as a rule."""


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


class TaskSamplingUpdate(RequestModel):
    """The sampling section as one save.

    Attributes:
        revision: The ``revision`` last read.
        sampling_value: Records sampled per round; at least 1 and below the dataset's
            record count (a rule).
        min_annotators: The fewest annotators per record; at least 2 (a rule).
        isolation_enabled: Whether data isolation is on.
        confirm_isolation_off: Whether the caller confirmed turning isolation off; needed
            only for that change.
    """

    revision: Revision
    sampling_value: Int32
    min_annotators: Int32
    isolation_enabled: StrictBool
    confirm_isolation_off: StrictBool = False
