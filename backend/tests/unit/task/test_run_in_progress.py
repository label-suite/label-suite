"""Two ways to tell whether a run is in progress say the same (annotation-answer-lock D1).

A write asks ``running_run`` after its locks. A read may not import that, because it comes with the
totals of the whole task, and asks the row it has anyway (``AnnotationTaskRow.is_running``).
"""

import uuid
from itertools import product

import pytest

from app.modules.task.repository import AnnotationTaskRow, CurrentCycle, LatestRound
from app.modules.task.service.run_progress_reader import running_run
from app.modules.task.statuses import TASK_STATUSES, TaskStatus
from app.modules.task.work_states import RUN_TYPES, RunType

ROUND_RUN, OFFICIAL = uuid.UUID(int=1), uuid.UUID(int=2)
CYCLES = ("no cycle", "no round", "a round", "a round and the official run", "the official run")


def _cycle(shape: str) -> CurrentCycle | None:
    if shape == "no cycle":
        return None
    latest = LatestRound(uuid.UUID(int=3), ROUND_RUN, 1, 5, "pending")
    return CurrentCycle(
        id=uuid.UUID(int=4),
        cycle_no=1,
        dataset_version_id=uuid.UUID(int=5),
        used_items=5,
        latest_round=latest if "a round" in shape else None,
        official_run_id=OFFICIAL if "official" in shape else None,
    )


def _row(status: TaskStatus, cycle: CurrentCycle | None) -> AnnotationTaskRow:
    """Return the row as the repository reads it for a task with this current cycle."""
    latest = None if cycle is None else cycle.latest_round
    return AnnotationTaskRow(
        task_id=uuid.UUID(int=6),
        name="made up",
        status=status,
        membership_id=uuid.UUID(int=7),
        role="annotator",
        settings={},
        config_version_id=uuid.UUID(int=8),
        dataset_version_id=uuid.UUID(int=5),
        cycle_no=1,
        is_current=cycle is not None,
        round_no=None if latest is None else latest.round_no,
        dry_run_id=None if latest is None else latest.run_id,
        official_run_id=None if cycle is None else cycle.official_run_id,
    )


@pytest.mark.parametrize("run_type", RUN_TYPES)
@pytest.mark.parametrize("status", TASK_STATUSES)
def test_a_read_and_a_write_agree_on_what_is_in_progress(
    status: TaskStatus, run_type: RunType
) -> None:
    for shape in CYCLES:
        cycle = _cycle(shape)
        row, running = _row(status, cycle), running_run(status, cycle)
        shown = row.run_id(run_type)

        expected = running is not None and running.id == shown
        assert row.is_running(run_type) is expected, shape


def test_each_stage_is_in_progress_in_one_status() -> None:
    """The comparison is worth something: both answers are there."""
    cycle = _cycle("a round and the official run")
    running = [
        (status, run_type)
        for status, run_type in product(TASK_STATUSES, RUN_TYPES)
        if _row(status, cycle).is_running(run_type)
    ]

    assert running == [
        ("dry_run_in_progress", "dry_run"),
        ("official_run_in_progress", "official_run"),
    ]
