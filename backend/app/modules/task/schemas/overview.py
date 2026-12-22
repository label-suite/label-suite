"""Overview schemas of the task module (schemas layer; api-contract §getTaskOverview).

An explicit allowlist (security-agent-rules S4) of counts, states and fixed keys. Project
leaders and reviewers get the same fields, except that ``publications`` is ``None`` for a
caller who does not lead the task. No agreement value, failure code, item, seed, revision
note, publisher or hint of the test set is part of it (Hard Rule 6).
"""

from typing import Literal

from app.core.schemas import ResponseModel, Timestamp
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType

__all__ = [
    "PublicationConditionKey",
    "RoundIaaStatus",
    "TaskOverviewData",
    "TaskPublicationConditionData",
    "TaskPublicationOptionData",
    "TaskTrialRoundData",
]

RoundIaaStatus = Literal["pending", "failed", "computed", "uncomputable"]
"""How far an ended round's agreement is: still computing, failed, computed with at least one
value, or computed without any."""

PublicationConditionKey = Literal[
    "annotators",
    "reviewers",
    "nonArbiterReviewers",
    "officialPoolAfterSampling",
    "officialPool",
    "iaaComputed",
    "datasetReady",
]
"""A condition of publishing, as the overview names it."""


class TaskTrialRoundData(ResponseModel):
    """One dry-run round of any of the task's publication cycles.

    Attributes:
        cycle_no: The publication cycle it belongs to, from 1.
        round_no: Its number within the cycle, from 1.
        item_count: How many items it drew.
        annotators_per_item: How many annotators each item was assigned to.
        completed_at: When it ended (UTC); ``None`` while it is still being annotated.
        iaa_status: How far its agreement is; ``None`` until the round ends. It says
            neither the value nor whether a threshold was met.
    """

    cycle_no: int
    round_no: int
    item_count: int
    annotators_per_item: int
    completed_at: Timestamp | None
    iaa_status: RoundIaaStatus | None


class TaskPublicationConditionData(ResponseModel):
    """One condition of a publication, met or not.

    Attributes:
        key: Which condition it is.
        met: Whether it holds now.
        required: The number needed, or ``None`` when the condition has none.
        actual: The number there is now, or ``None`` when there is none or it is unknown.
    """

    key: PublicationConditionKey
    met: bool
    required: int | None
    actual: int | None


class TaskPublicationOptionData(ResponseModel):
    """A publication the task's status allows now, with every condition it needs.

    Attributes:
        kind: The next dry-run round, or the official run.
        item_count: How many items it would hold; ``None`` when that is not known.
        revision_notes_required: Whether it needs revision notes.
        arbiter_missing: Whether the review roster has no active arbiter; a warning that
            never prevents publishing.
        can_publish: Whether every condition is met.
        conditions: Every condition in a fixed order, the met ones included.
    """

    kind: RunType
    item_count: int | None
    revision_notes_required: bool
    arbiter_missing: bool
    can_publish: bool
    conditions: list[TaskPublicationConditionData]


class TaskOverviewData(ResponseModel):
    """A task's rounds, its item counts and what can be published next.

    Attributes:
        status: The task status.
        current_cycle_no: The current publication cycle; ``None`` for a draft and the last
            one for a completed task.
        current_round_no: The latest round of the current cycle, or ``None``.
        next_round_no: The number the next dry-run round would get; ``None`` once no
            further round can follow.
        total_item_count: How many items the dataset holds; ``None`` without a dataset.
        used_trial_item_count: How many items the current cycle's rounds drew; ``None``
            for a draft.
        official_pool_item_count: How many items the rounds left for the official run;
            ``None`` for a draft or without a dataset.
        rounds: Every round, earlier cycles included, by cycle and round number.
        publications: What can be published now, for a caller who leads the task; ``None``
            for everyone else. A draft has one entry, a task awaiting confirmation has the
            official run and then the next round, and any other status has none.
    """

    status: TaskStatus
    current_cycle_no: int | None
    current_round_no: int | None
    next_round_no: int | None
    total_item_count: int | None
    used_trial_item_count: int | None
    official_pool_item_count: int | None
    rounds: list[TaskTrialRoundData]
    publications: list[TaskPublicationOptionData] | None
