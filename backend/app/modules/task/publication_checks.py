"""What a publication needs: its conditions, its revision notes and its digest.

``conditions`` is the only place that decides whether a task can be published
(trial-rounds design D3). The overview shows its result and the publication refuses with
it, so the two never disagree. Pure functions; nothing here reads the database or knows an
output type by its key (Hard Rule 5), and no problem carries a count, a name or the text
sent (Hard Rules 6 and 9).
"""

import hashlib
import json
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.task.dataset_items import DatasetBinding
from app.modules.task.schemas import (
    PublicationConditionKey,
    TaskPublicationCreate,
    TaskRevisionNotes,
)
from app.modules.task.statuses import TaskStatus
from app.modules.task.task_create_rules import CreateProblem, PublicationProblemCode
from app.modules.task.work_states import RunType

__all__ = [
    "REVISION_NOTE_MAX_LENGTH",
    "PublicationCondition",
    "PublicationFacts",
    "condition_problems",
    "conditions",
    "note_problems",
    "publication_kinds",
    "request_digest",
]

REVISION_NOTE_MAX_LENGTH = 10_000
"""The most code points of each revision note."""


@dataclass(frozen=True)
class PublicationFacts:
    """What the conditions are decided from, as read in one transaction.

    Attributes:
        status: The task status.
        sampling_value: Items a dry-run round draws.
        min_annotators: Annotators each dry-run item needs.
        annotator_ids: The memberships of the task's active annotators, in member-list order.
        reviewers: Reviewers on the review roster who can review.
        arbiters: Those of them who also arbitrate.
        arbiter_listed: Whether the roster has an arbiter active in the task, whatever their
            platform account; no condition reads it.
        unselected_reviewers: Reviewers who can review and are not on the roster; no condition
            reads it.
        dataset: The dataset the publication would use; ``None`` when the task has none.
        used_items: Items the current cycle's rounds have drawn.
        latest_iaa_status: The latest round's stored computation status, or ``None``
            without a round.
    """

    status: TaskStatus
    sampling_value: int
    min_annotators: int
    annotator_ids: tuple[uuid.UUID, ...]
    reviewers: int
    arbiters: int
    arbiter_listed: bool
    unselected_reviewers: int
    dataset: DatasetBinding | None
    used_items: int
    latest_iaa_status: str | None

    @property
    def pool(self) -> int | None:
        """Items not drawn yet, at least 0; ``None`` without a dataset."""
        if self.dataset is None:
            return None
        return max(self.dataset.item_count - self.used_items, 0)


@dataclass(frozen=True)
class PublicationCondition:
    """One condition of a publication.

    Attributes:
        key: Which condition it is.
        met: Whether it holds.
        required: The number needed, or ``None`` when it has none.
        actual: The number there is, or ``None`` when it has none or it is unknown.
    """

    key: PublicationConditionKey
    met: bool
    required: int | None
    actual: int | None


_PROBLEM_CODES: dict[PublicationConditionKey, PublicationProblemCode] = {
    "annotators": "annotators_short",
    "reviewers": "reviewers_short",
    "nonArbiterReviewers": "non_arbiter_reviewers_short",
    "officialPoolAfterSampling": "official_pool_short",
    "officialPool": "official_pool_short",
    "iaaComputed": "iaa_not_computed",
    "datasetReady": "dataset_not_ready",
}
_POOL_KEYS: frozenset[PublicationConditionKey] = frozenset(
    {"officialPoolAfterSampling", "officialPool"}
)


def publication_kinds(status: TaskStatus) -> tuple[RunType, ...]:
    """Return the publications a task in ``status`` allows, in the order they are offered."""
    if status == "draft":
        return ("dry_run",)
    if status == "waiting_iaa_confirmation":
        return ("official_run", "dry_run")
    return ()


def _at_least(
    key: PublicationConditionKey, required: int, actual: int | None
) -> PublicationCondition:
    return PublicationCondition(key, actual is not None and actual >= required, required, actual)


def conditions(kind: RunType, facts: PublicationFacts) -> tuple[PublicationCondition, ...]:
    """Return every condition of publishing ``kind``, met or not, in a fixed order.

    A dry run has to leave at least one item for the official run, so the most it may draw
    is one less than the pool. Whether the latest round is computed only counts while the
    task awaits confirmation, and the dataset's readiness is listed only when it is not
    ready. A missing arbiter is not a condition.
    """
    pool = facts.pool
    listed = [
        _at_least("annotators", facts.min_annotators, len(facts.annotator_ids)),
        _at_least("reviewers", 1, facts.reviewers),
        _at_least("nonArbiterReviewers", 1, facts.reviewers - facts.arbiters),
    ]
    if kind == "dry_run":
        most = None if pool is None else max(pool - 1, 0)
        listed.append(_at_least("officialPoolAfterSampling", facts.sampling_value, most))
    else:
        listed.append(_at_least("officialPool", 1, pool))
    if facts.status == "waiting_iaa_confirmation":
        computed = facts.latest_iaa_status == "done"
        listed.append(PublicationCondition("iaaComputed", computed, None, None))
    if facts.dataset is not None and facts.dataset.block_reason is not None:
        listed.append(PublicationCondition("datasetReady", False, None, None))
    return tuple(listed)


def condition_problems(listed: Sequence[PublicationCondition]) -> list[CreateProblem]:
    """Return one problem per condition that is not met, in order; the path is empty."""
    return [CreateProblem((), _problem_code(item)) for item in listed if not item.met]


def _problem_code(condition: PublicationCondition) -> PublicationProblemCode:
    if condition.key in _POOL_KEYS and condition.actual is None:
        return "dataset_missing"
    return _PROBLEM_CODES[condition.key]


def _text_problem(field: str, text: str) -> list[CreateProblem]:
    """Return the first problem of one note: blank, too long, or not storable."""
    path = ("revisionNotes", field)
    if not text.strip():
        return [CreateProblem(path, "note_required")]
    if len(text) > REVISION_NOTE_MAX_LENGTH:
        return [CreateProblem(path, "too_long")]
    if "\x00" in text:
        return [CreateProblem(path, "invalid_characters")]
    return []


def note_problems(round_no: int | None, notes: TaskRevisionNotes | None) -> list[CreateProblem]:
    """Return every problem of the revision notes of a publication.

    Args:
        round_no: The round it would publish; ``None`` for the official run.
        notes: The notes as sent.

    Returns:
        At most one problem per field. The first round and the official run take no notes.
        A later round needs the findings and exactly one of the other two: with both, the
        reason is the one not allowed; with neither, the summary is the one required.
    """
    if round_no is None or round_no == 1:
        return [] if notes is None else [CreateProblem(("revisionNotes",), "note_not_allowed")]
    findings = "" if notes is None else notes.prior_round_findings
    summary = None if notes is None else notes.guideline_change_summary
    reason = None if notes is None else notes.no_change_reason
    problems = _text_problem("priorRoundFindings", findings)
    if summary is not None or reason is None:
        problems += _text_problem("guidelineChangeSummary", summary or "")
    if summary is not None and reason is not None:
        problems.append(CreateProblem(("revisionNotes", "noChangeReason"), "note_not_allowed"))
    elif reason is not None:
        problems += _text_problem("noChangeReason", reason)
    return problems


def request_digest(request: TaskPublicationCreate) -> str:
    """Return the digest that tells a repeat of a publication request from another one.

    The hex SHA-256 of the request as canonical JSON, texts included as they were sent.
    """
    content = request.model_dump(mode="json", by_alias=True)
    text = json.dumps(content, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode()).hexdigest()
