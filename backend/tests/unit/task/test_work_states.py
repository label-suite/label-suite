"""Unit tests for the annotation work value sets (data-table-dictionary §六, §七; design D3).

Every CHECK of the nine annotation work tables is built from these tuples, so the
expected values are written out here instead of being read back from the dictionary
file: a change to a tuple must fail this test before it reaches a migration.
"""

from typing import get_args

from app.modules.task.work_states import (
    ANNOTATION_RECORD_STATUSES,
    ANSWER_CHANGING_ACTIONS,
    ARBITRATION_CHOICES,
    CYCLE_CLOSE_REASONS,
    HISTORY_ACTIONS,
    IAA_COMPUTATION_STATUSES,
    RUN_TYPES,
    SNAPSHOT_ACTIONS,
    SUBMISSION_STATUSES,
    AnnotationRecordStatus,
    ArbitrationChoice,
    HistoryAction,
    RunType,
)


def test_run_types_are_dry_run_and_official_run() -> None:
    assert RUN_TYPES == ("dry_run", "official_run")
    assert set(get_args(RunType)) == set(RUN_TYPES)


def test_a_cycle_closes_as_rejected_or_completed() -> None:
    assert CYCLE_CLOSE_REASONS == ("rejected", "completed")


def test_the_iaa_computation_statuses_are_pending_done_and_failed() -> None:
    assert IAA_COMPUTATION_STATUSES == ("pending", "done", "failed")


def test_an_annotation_record_is_saved_submitted_or_abandoned() -> None:
    assert ANNOTATION_RECORD_STATUSES == ("saved", "submitted", "abandoned")
    assert set(get_args(AnnotationRecordStatus)) == set(ANNOTATION_RECORD_STATUSES)


def test_the_submission_statuses_are_pending_running_done_and_failed() -> None:
    assert SUBMISSION_STATUSES == ("pending", "running", "done", "failed")


def test_the_history_actions_are_the_eight_of_the_dictionary() -> None:
    assert HISTORY_ACTIONS == (
        "draft_saved",
        "submitted",
        "modified",
        "accepted",
        "bypassed",
        "adjudicated",
        "exception_resolved",
        "excluded",
    )
    assert set(get_args(HistoryAction)) == set(HISTORY_ACTIONS)


def test_abandoning_a_draft_is_not_a_history_action() -> None:
    assert "abandoned" not in HISTORY_ACTIONS


def test_only_submitting_modifying_and_adjudicating_change_the_answer() -> None:
    assert ANSWER_CHANGING_ACTIONS == ("submitted", "modified", "adjudicated")
    assert set(ANSWER_CHANGING_ACTIONS) <= set(HISTORY_ACTIONS)


def test_the_database_asks_a_ruling_for_no_snapshot() -> None:
    """A ruling writes one event per item and keeps one snapshot per output type."""
    assert set(ANSWER_CHANGING_ACTIONS) - set(SNAPSHOT_ACTIONS) == {"adjudicated"}
    assert SNAPSHOT_ACTIONS == ("submitted", "modified")


def test_the_three_choices_of_an_arbiter() -> None:
    assert (
        ARBITRATION_CHOICES == get_args(ArbitrationChoice) == ("annotator", "reviewer", "neither")
    )
