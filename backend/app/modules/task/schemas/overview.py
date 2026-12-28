"""Overview schemas of the task module (schemas layer; api-contract §getTaskOverview).

An explicit allowlist (security-agent-rules S4) of counts, states, fixed keys, each ended
round's agreement and the reason a cycle went back to draft. Project leaders and reviewers get
the same fields, except that ``progress`` and ``publications`` are ``None`` for a caller who
does not lead the task. No failure code, algorithm, job, item, seed, revision note, publisher,
answer or hint of the test set is part of it (Hard Rule 6).
"""

from typing import Literal

from app.core.schemas import ResponseModel, Timestamp
from app.modules.task.schemas.lifecycle import CycleCloseReason
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType

__all__ = [
    "AgreementResult",
    "OutputAgreementStatus",
    "ProgressConditionKey",
    "PublicationConditionKey",
    "RoundIaaStatus",
    "TaskOutputAgreementData",
    "TaskOverviewData",
    "TaskProgressConditionData",
    "TaskPublicationConditionData",
    "TaskPublicationOptionData",
    "TaskRoundAgreementData",
    "TaskRunCycleData",
    "TaskRunProgressData",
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


ProgressConditionKey = Literal[
    "assignedWork",
    "submittedWork",
    "reviewsFinalized",
    "disputesResolved",
    "exceptionsResolved",
    "qualityReady",
]
"""A condition of ending the running dry run or of completing the task."""

AgreementResult = Literal["passed", "failed", "undetermined"]
"""Whether a round met its thresholds: every one of them, not all, or it cannot be said."""

OutputAgreementStatus = Literal["computed", "uncomputable", "not_measured"]
"""Whether an output type has a value: it has, it could not be computed this time, or the type
has no automatic metric at all."""


class TaskOutputAgreementData(ResponseModel):
    """One output type's agreement in one round.

    Attributes:
        output_type: The output type's key.
        name: Its name in the request's language; its key once the platform no longer
            lists the type.
        status: Whether there is a value, and why not.
        value: The value as computed, not rounded; ``None`` unless ``status`` is
            ``computed``.
        std: The standard deviation of the agreement between pairs of annotators, or
            ``None`` when there is none.
        threshold: The target threshold when the round was published; ``None`` without one.
        met: Whether the value reaches the threshold; ``None`` unless there are both.
    """

    output_type: str
    name: str
    status: OutputAgreementStatus
    value: float | None
    std: float | None
    threshold: float | None
    met: bool | None


class TaskRoundAgreementData(ResponseModel):
    """What the agreement of a computed round says.

    Attributes:
        result: Passed, failed, or not determined.
        met_count: How many output types reach their threshold.
        threshold_count: How many output types have a threshold, the ones without a value
            included.
        outputs: Every output type the round's cycle froze, in the settings' order.
    """

    result: AgreementResult
    met_count: int
    threshold_count: int
    outputs: list[TaskOutputAgreementData]


class TaskTrialRoundData(ResponseModel):
    """One dry-run round of any of the task's publication cycles.

    Attributes:
        cycle_no: The publication cycle it belongs to, from 1.
        round_no: Its number within the cycle, from 1.
        item_count: How many items it drew.
        annotators_per_item: How many annotators each item was assigned to.
        completed_at: When it ended (UTC); ``None`` while it is still being annotated.
        iaa_status: How far its agreement is; ``None`` until the round ends.
        agreement: The agreement of each output type and whether the round passed; ``None``
            until it was computed, with or without a value.
    """

    cycle_no: int
    round_no: int
    item_count: int
    annotators_per_item: int
    completed_at: Timestamp | None
    iaa_status: RoundIaaStatus | None
    agreement: TaskRoundAgreementData | None


class TaskRunCycleData(ResponseModel):
    """One publication cycle and how it ended.

    Attributes:
        cycle_no: Its number within the task, from 1.
        closed_at: When it was closed (UTC); ``None`` while it is open.
        close_reason: How it was closed; ``None`` while it is open.
        rejection_reason: Why the task went back to draft, as the project leader wrote it;
            empty when no reason was given, ``None`` when it did not go back to draft.
    """

    cycle_no: int
    closed_at: Timestamp | None
    close_reason: CycleCloseReason | None
    rejection_reason: str | None


class TaskProgressConditionData(ResponseModel):
    """One condition of ending what is running now, met or not.

    Attributes:
        key: Which condition it is.
        met: Whether it holds now.
        actual: How much is left; ``None`` when that is unknown, when there is nothing to
            review yet, and always for ``qualityReady``.
    """

    key: ProgressConditionKey
    met: bool
    actual: int | None


class TaskRunProgressData(ResponseModel):
    """What is left of the running dry-run round or of the official run.

    Attributes:
        can_complete: Whether every condition is met. A dry-run round ends by itself; an
            official run ends when a project leader completes the task.
        conditions: Every condition in a fixed order, the met ones included.
    """

    can_complete: bool
    conditions: list[TaskProgressConditionData]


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
        unselected_reviewer_count: How many reviewers could review but are not on the review
            roster; it is no condition.
        single_annotator: Whether really only one person annotates, so that no agreement between
            annotators can be computed. It is no condition, and the same in every option.
        can_publish: Whether every condition is met.
        conditions: Every condition in a fixed order, the met ones included.
    """

    kind: RunType
    item_count: int | None
    revision_notes_required: bool
    arbiter_missing: bool
    unselected_reviewer_count: int
    single_annotator: bool
    can_publish: bool
    conditions: list[TaskPublicationConditionData]


class TaskOverviewData(ResponseModel):
    """A task's cycles and rounds, its item counts and what comes next.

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
        cycles: Every publication cycle, the oldest first; empty before the first
            publication.
        rounds: Every round, earlier cycles included, by cycle and round number.
        progress: What is left of the dry-run round or the official run in progress, for a
            caller who leads the task; ``None`` for everyone else and in any other status.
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
    cycles: list[TaskRunCycleData]
    rounds: list[TaskTrialRoundData]
    progress: TaskRunProgressData | None
    publications: list[TaskPublicationOptionData] | None
