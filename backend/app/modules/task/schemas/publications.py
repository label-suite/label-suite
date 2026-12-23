"""Publication schemas of the task module (schemas layer; api-contract §createTaskPublication).

One request publishes a dry-run round or the official run, told apart by ``kind``. Only its
shape is checked here (``422``); the revision notes' content and the conditions are rules
(``400``). The response is an explicit allowlist (security-agent-rules S4) of numbers and a
time: no drawn item, seed, digest, assignee or revision note, because a project leader may
annotate the same task (Hard Rule 6).
"""

from pydantic import StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.work_states import RunType

__all__ = ["TaskPublicationCreate", "TaskPublicationData", "TaskRevisionNotes"]


class TaskRevisionNotes(RequestModel):
    """What changed since the previous round; stored as sent and returned by no response.

    Attributes:
        prior_round_findings: What the previous round showed.
        guideline_change_summary: What changed in the guideline, or ``None`` when nothing
            did.
        no_change_reason: Why the guideline did not change; any value but ``None`` says it
            did not.
    """

    prior_round_findings: StrictStr
    guideline_change_summary: StrictStr | None
    no_change_reason: StrictStr | None


class TaskPublicationCreate(RequestModel):
    """One publication; every field is required.

    Attributes:
        kind: Publish the next dry-run round, or start the official run.
        cycle_no: The task's current cycle as the caller last read it, or ``None`` for a
            draft, even one that had cycles before. Every cycle starts from round 1, so
            the round alone would not tell a stale page.
        latest_round_no: The latest round of that cycle as the caller last read it, or
            ``None`` for a draft.
        revision_notes: The notes a second or later round needs; ``None`` for the first
            round and the official run.
    """

    kind: RunType
    cycle_no: StrictInt | None
    latest_round_no: StrictInt | None
    revision_notes: TaskRevisionNotes | None


class TaskPublicationData(ResponseModel):
    """What one publication created; a repeat of the same request returns the same.

    Attributes:
        kind: Which of the two was published.
        cycle_no: The task's publication cycle, from 1; a new one starts after the task
            goes back to draft.
        round_no: The round within the cycle, from 1; ``None`` for the official run.
        item_count: How many items it holds.
        annotators_per_item: How many annotators each item was assigned to; 1 for the
            official run.
        published_at: When it was published (UTC).
    """

    kind: RunType
    cycle_no: int
    round_no: int | None
    item_count: int
    annotators_per_item: int
    published_at: Timestamp
