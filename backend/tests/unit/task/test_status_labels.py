"""The two copies of the status and stage labels stay word for word with spec 03-01 Q31.

The frontend shows the statuses and a draft's "no list yet" from ``taskList.json`` and the two
stages from ``common.json``, where every page shares them; the backend keeps its own copy in
``app/modules/task/statuses.py`` only to match list keywords (task-list design 決策 6,
clarification P4). Both must equal the Q31 table, written out below, for the five
statuses, the two annotation stages and a draft's "no list yet".
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.statuses import (
    ANNOTATION_STAGES,
    TASK_STATUSES,
    stage_name,
    status_name,
)

LOCALES_DIR = Path(__file__).resolve().parents[4] / "frontend/src/lib/i18n/locales"

Q31: dict[str, dict[str, dict[str, str]]] = {
    "zh-TW": {
        "statuses": {
            "draft": "草稿",
            "dry_run_in_progress": "試標中",
            "waiting_iaa_confirmation": "等待 IAA 確認",
            "official_run_in_progress": "正式標記中",
            "completed": "已完成",
        },
        "stages": {"dry_run": "試標", "official_run": "正式標記", "none": "未建立清單"},
    },
    "en": {
        "statuses": {
            "draft": "Draft",
            "dry_run_in_progress": "Dry Run in Progress",
            "waiting_iaa_confirmation": "Awaiting IAA Confirmation",
            "official_run_in_progress": "Official Run in Progress",
            "completed": "Completed",
        },
        "stages": {"dry_run": "Dry Run", "official_run": "Official Run", "none": "No List Yet"},
    },
}
"""Spec 03-01 Q31, rows 標記階段 and 狀態; ``none`` is what a draft shows (未建立清單)."""


def _messages(locale: str, file: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((LOCALES_DIR / locale / file).read_text(encoding="utf-8"))
    return data


def _frontend(locale: str) -> dict[str, dict[str, str]]:
    listed = _messages(locale, "taskList.json")
    shared = _messages(locale, "common.json")
    return {"statuses": listed["statuses"], "stages": {**shared["runStage"], **listed["stages"]}}


def _backend(locale: str) -> dict[str, dict[str, str]]:
    stages = {stage: stage_name(stage, locale) for stage in ANNOTATION_STAGES}
    return {
        "statuses": {status: status_name(status, locale) for status in TASK_STATUSES},
        "stages": {**stages, "none": stage_name(None, locale)},
    }


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
def test_the_frontend_labels_equal_spec_q31(locale: str) -> None:
    assert _frontend(locale) == Q31[locale]


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
def test_the_backend_labels_equal_spec_q31(locale: str) -> None:
    assert _backend(locale) == Q31[locale]


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
def test_the_two_copies_are_the_same(locale: str) -> None:
    assert _frontend(locale) == _backend(locale)
