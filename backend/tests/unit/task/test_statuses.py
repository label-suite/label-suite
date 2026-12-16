"""Unit tests for the task statuses, annotation stages and their names (task-list sd §狀態).

The stage is derived from the status while ``task_run`` does not exist (clarification
D1): a draft has none, the two dry-run statuses are ``dry_run`` and the two official
statuses are ``official_run``. The names are only used to match keywords and must equal
spec 03-01 Q31 word for word.
"""

import pytest

from app.modules.task.statuses import (
    ANNOTATION_STAGES,
    TASK_STATUSES,
    as_task_status,
    stage_name,
    stage_of,
    status_name,
    statuses_in_stage,
)

STATUS_NAMES = {
    "zh-TW": ("草稿", "試標中", "等待 IAA 確認", "正式標記中", "已完成"),
    "en": (
        "Draft",
        "Dry Run in Progress",
        "Awaiting IAA Confirmation",
        "Official Run in Progress",
        "Completed",
    ),
}
STAGE_NAMES = {
    "zh-TW": ("試標", "正式標記", "未建立清單"),
    "en": ("Dry Run", "Official Run", "No List Yet"),
}


def test_stage_of_derives_the_stage_from_each_status() -> None:
    assert [stage_of(status) for status in TASK_STATUSES] == [
        None,
        "dry_run",
        "dry_run",
        "official_run",
        "official_run",
    ]


def test_statuses_in_stage_is_the_inverse_of_stage_of() -> None:
    assert ANNOTATION_STAGES == ("dry_run", "official_run")
    assert statuses_in_stage("dry_run") == {"dry_run_in_progress", "waiting_iaa_confirmation"}
    assert statuses_in_stage("official_run") == {"official_run_in_progress", "completed"}


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
def test_status_and_stage_names_equal_spec_q31(locale: str) -> None:
    assert tuple(status_name(status, locale) for status in TASK_STATUSES) == STATUS_NAMES[locale]
    stages = (stage_name("dry_run", locale), stage_name("official_run", locale))
    assert (*stages, stage_name(None, locale)) == STAGE_NAMES[locale]


@pytest.mark.parametrize("stored", list(TASK_STATUSES))
def test_as_task_status_returns_each_stored_status(stored: str) -> None:
    assert as_task_status(stored) == stored


@pytest.mark.parametrize("stored", ["", "archived", "Draft", "draft "])
def test_as_task_status_rejects_a_value_that_is_not_a_status(stored: str) -> None:
    with pytest.raises(ValueError, match="not a task status"):
        as_task_status(stored)


def test_as_task_status_then_stage_of_gives_the_stage_of_each_stored_value() -> None:
    assert {stored: stage_of(as_task_status(stored)) for stored in TASK_STATUSES} == {
        "draft": None,
        "dry_run_in_progress": "dry_run",
        "waiting_iaa_confirmation": "dry_run",
        "official_run_in_progress": "official_run",
        "completed": "official_run",
    }
