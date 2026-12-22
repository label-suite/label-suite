"""When a dry-run round is done and when a task can be completed (spec task-lifecycle "試標五個
條件都滿足時自動進到等待 IAA 確認", "結案五個條件都滿足才能標記完成", "讀不到的數字不當成零";
system-design §五種數字)."""

from dataclasses import replace

import pytest

from app.modules.task.run_progress import (
    ProgressCondition,
    RunProgress,
    official_conditions,
    review_data_exists,
    trial_conditions,
)

DONE = RunProgress(
    unassigned=0, unsubmitted=0, submitted=6, pending_review=0, disputed=0, exceptions=0
)
TRIAL_KEYS = [
    "assignedWork",
    "submittedWork",
    "reviewsFinalized",
    "disputesResolved",
    "exceptionsResolved",
]
OFFICIAL_KEYS = [*TRIAL_KEYS[1:], "qualityReady"]


def _open(listed: tuple[ProgressCondition, ...]) -> list[tuple[str, int | None]]:
    return [(item.key, item.actual) for item in listed if not item.met]


def test_a_finished_round_lists_every_condition_in_order() -> None:
    assert trial_conditions(DONE) == tuple(ProgressCondition(key, True, 0) for key in TRIAL_KEYS)


@pytest.mark.parametrize(
    ("field", "key"),
    [
        ("unassigned", "assignedWork"),
        ("unsubmitted", "submittedWork"),
        ("pending_review", "reviewsFinalized"),
        ("disputed", "disputesResolved"),
        ("exceptions", "exceptionsResolved"),
    ],
)
def test_each_number_holds_its_own_condition_of_a_round_open(field: str, key: str) -> None:
    listed = trial_conditions(replace(DONE, **{field: 3}))

    assert [item.key for item in listed] == TRIAL_KEYS
    assert _open(listed) == [(key, 3)]


@pytest.mark.parametrize(
    ("changes", "key", "left"),
    [
        ({"unassigned": 2}, "submittedWork", 2),
        ({"unsubmitted": 3}, "submittedWork", 3),
        ({"unassigned": 2, "unsubmitted": 3}, "submittedWork", 5),
        ({"pending_review": 4}, "reviewsFinalized", 4),
        ({"disputed": 1}, "disputesResolved", 1),
        ({"exceptions": 7}, "exceptionsResolved", 7),
    ],
)
def test_completing_counts_unassigned_work_as_not_submitted(
    changes: dict[str, int], key: str, left: int
) -> None:
    listed = official_conditions(replace(DONE, **changes), "done")

    assert [item.key for item in listed] == OFFICIAL_KEYS
    assert _open(listed) == [(key, left)]


@pytest.mark.parametrize(
    ("iaa_status", "ready"), [("done", True), (None, True), ("pending", False), ("failed", False)]
)
def test_the_quality_is_ready_once_computed_or_without_a_round(
    iaa_status: str | None, ready: bool
) -> None:
    assert official_conditions(DONE, iaa_status)[-1] == ProgressCondition(
        "qualityReady", ready, None
    )


def test_numbers_that_cannot_be_read_are_not_zero() -> None:
    unread = [ProgressCondition(key, False, None) for key in TRIAL_KEYS]

    assert list(trial_conditions(None)) == unread
    assert list(official_conditions(None, "done")) == [
        *unread[1:],
        ProgressCondition("qualityReady", True, None),
    ]


@pytest.mark.parametrize(
    ("unassigned", "unsubmitted", "submitted", "exists"),
    [
        pytest.param(0, 60, 0, False, id="just published"),
        pytest.param(6, 0, 0, False, id="nobody holds the work"),
        pytest.param(1, 58, 1, True, id="the first one submitted"),
        pytest.param(0, 0, 60, True, id="everything submitted"),
        pytest.param(0, 0, 0, True, id="everything excluded"),
    ],
)
def test_there_is_review_data_once_something_was_submitted(
    unassigned: int, unsubmitted: int, submitted: int, exists: bool
) -> None:
    progress = replace(DONE, unassigned=unassigned, unsubmitted=unsubmitted, submitted=submitted)

    assert review_data_exists(progress) is exists
