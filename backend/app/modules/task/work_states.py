"""Value sets of the annotation work tables (data-table-dictionary §六, §七).

Each CHECK that limits a column of the nine annotation work tables to a fixed set of values
is built from one tuple here, the same way ``statuses.py`` feeds ``ck_task_status_allowed``.
The CHECK texts must stay equal to the migration's literals
(``tests/unit/test_check_constraints_match_migrations.py``), so reordering or adding a value
needs a new migration. Task statuses and annotation stages stay in ``statuses.py``: those
are read by the task list, these by the annotation work.
"""

from typing import Literal

__all__ = [
    "ANNOTATION_RECORD_STATUSES",
    "ANSWER_CHANGING_ACTIONS",
    "ARBITRATION_CHOICES",
    "CYCLE_CLOSE_REASONS",
    "HISTORY_ACTIONS",
    "IAA_COMPUTATION_STATUSES",
    "RUN_TYPES",
    "SNAPSHOT_ACTIONS",
    "SUBMISSION_STATUSES",
    "AnnotationRecordStatus",
    "ArbitrationChoice",
    "HistoryAction",
    "ReviewUnitState",
    "RunType",
]

ReviewUnitState = Literal["pending", "disputed", "finalized"]
"""How far a review unit is: nobody reviewed it, somebody did, or it is settled. Never stored."""

RunType = Literal["dry_run", "official_run"]
"""The annotation stage a run publishes: a dry run or the official run."""

RUN_TYPES: tuple[RunType, ...] = ("dry_run", "official_run")
"""Allowed values of ``task_run.run_type``."""

CYCLE_CLOSE_REASONS: tuple[str, ...] = ("rejected", "completed")
"""Allowed values of ``task_run_cycle.close_reason``.

``rejected`` closes the cycle when the task goes back to draft; ``completed`` closes it when
the official run is finished.
"""

IAA_COMPUTATION_STATUSES: tuple[str, ...] = ("pending", "done", "failed")
"""Allowed values of ``task_trial_round.iaa_computation_status``; a new round is ``pending``."""

AnnotationRecordStatus = Literal["saved", "submitted", "abandoned"]
"""A stored annotation record status. "Not started" is derived (no live record), never stored."""

ANNOTATION_RECORD_STATUSES: tuple[AnnotationRecordStatus, ...] = (
    "saved",
    "submitted",
    "abandoned",
)
"""Allowed values of ``annotation_record.status``."""

SUBMISSION_STATUSES: tuple[str, ...] = ("pending", "running", "done", "failed")
"""Allowed values of ``submission.status``; a new scoring job is ``pending``."""

HistoryAction = Literal[
    "draft_saved",
    "submitted",
    "modified",
    "accepted",
    "bypassed",
    "adjudicated",
    "exception_resolved",
    "excluded",
]
"""An action recorded in the annotation history. Abandoning a draft is not one."""

HISTORY_ACTIONS: tuple[HistoryAction, ...] = (
    "draft_saved",
    "submitted",
    "modified",
    "accepted",
    "bypassed",
    "adjudicated",
    "exception_resolved",
    "excluded",
)
"""Allowed values of ``annotation_history_event.action``."""

ANSWER_CHANGING_ACTIONS: tuple[HistoryAction, ...] = ("submitted", "modified", "adjudicated")
"""Actions that change the answer; ``record_history`` asks for the snapshot of each."""

SNAPSHOT_ACTIONS: tuple[HistoryAction, ...] = ("submitted", "modified")
"""Actions whose event the database refuses without ``result_snapshot``.

A ruling is not one: it writes many events and keeps one snapshot per output type.
"""

ArbitrationChoice = Literal["annotator", "reviewer", "neither"]
"""Whose answer an arbiter took for a disputed item; ``neither`` leaves it to the leader."""

ARBITRATION_CHOICES: tuple[ArbitrationChoice, ...] = ("annotator", "reviewer", "neither")
"""Allowed values of ``annotation_arbitration_vote.choice``."""
