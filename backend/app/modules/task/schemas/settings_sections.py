"""Requests of the guideline, sampling and review sections (schemas layer; api-contract.md).

Each request is the whole of one section, camelCase only, with every undeclared field
refused (``422``). Checks against the stored task (a kept attachment that does not exist,
a sample beyond the dataset, a reviewer who is not an active reviewer of the task) are
rules, not schema, so they answer ``400`` with paths and codes only.
"""

import uuid
from typing import Annotated

from pydantic import Field, StrictBool, StrictFloat, StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.schemas.settings import Revision

__all__ = [
    "AGREEMENT_THRESHOLDS_MAX_ENTRIES",
    "REVIEW_ROSTER_MAX_ENTRIES",
    "Int32",
    "TaskAgreementThresholdEntry",
    "TaskGuidelineFields",
    "TaskReviewRosterEligibleData",
    "TaskReviewRosterData",
    "TaskReviewRosterEntry",
    "TaskReviewRosterUpdate",
    "TaskSamplingUpdate",
]

REVIEW_ROSTER_MAX_ENTRIES = 500
"""The most reviewers one roster save may list; more is ``422``."""

AGREEMENT_THRESHOLDS_MAX_ENTRIES = 100
"""The most target thresholds one sampling save may list; more is ``422``."""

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


class TaskAgreementThresholdEntry(RequestModel):
    """The target threshold of one output type.

    Attributes:
        output_type: The output type's key; one of the task's that has a registered default
            (a rule).
        target_threshold: From 0 to 1 (a rule), with any number of decimals; stored as sent.
    """

    output_type: StrictStr
    target_threshold: StrictFloat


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
        agreement_thresholds: Every target threshold of the task; an output type that is
            not listed has none afterwards. Required, so a caller that does not know the
            field cannot clear them; at most ``AGREEMENT_THRESHOLDS_MAX_ENTRIES``.
    """

    revision: Revision
    sampling_value: Int32
    min_annotators: Int32
    isolation_enabled: StrictBool
    confirm_isolation_off: StrictBool = False
    agreement_thresholds: Annotated[
        list[TaskAgreementThresholdEntry], Field(max_length=AGREEMENT_THRESHOLDS_MAX_ENTRIES)
    ]


class TaskReviewRosterEntry(RequestModel):
    """One reviewer on the roster, in display order.

    Attributes:
        membership_id: The reviewer's membership in the task.
        arbiter: Whether the reviewer also arbitrates.
    """

    membership_id: uuid.UUID
    arbiter: StrictBool


class TaskReviewRosterUpdate(RequestModel):
    """The review roster as one save.

    Attributes:
        revision: The ``revision`` last read.
        reviewers: The reviewers in display order; at most ``REVIEW_ROSTER_MAX_ENTRIES``.
    """

    revision: Revision
    reviewers: Annotated[list[TaskReviewRosterEntry], Field(max_length=REVIEW_ROSTER_MAX_ENTRIES)]


class TaskReviewRosterEligibleData(ResponseModel):
    """One active reviewer who can be put on the roster; never an Email.

    Attributes:
        membership_id: The reviewer's membership in the task.
        name: The current name; ``None`` once the account is deleted.
        deleted_code: The deleted account's code; ``None`` otherwise.
        selected: Whether the reviewer is on the roster.
        arbiter: Whether the reviewer also arbitrates; never true when not selected.
    """

    membership_id: uuid.UUID
    name: str | None
    deleted_code: str | None
    selected: bool
    arbiter: bool


class TaskReviewRosterData(ResponseModel):
    """The reviewers eligible for the roster and the ``revision`` a save sends back.

    Attributes:
        eligible_reviewers: Every active reviewer of the task, roster members first in roster
            order, the others by when they joined.
        revision: The same ``revision`` as the settings.
    """

    eligible_reviewers: list[TaskReviewRosterEligibleData]
    revision: str
