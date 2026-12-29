"""The words of the completion status are the same in the search and on the page.

An annotator searches for what is on the screen (spec 04-01 §篩選與搜尋 第 17 條), so the
platform's copy must equal the frontend's (change annotator-list-view D5).
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.search_rules import annotator_words, item_status_names, unit_state_names
from app.modules.task.service.annotation_tasks import STATUS_OF

LOCALES = Path(__file__).resolve().parents[3] / "frontend/src/lib/i18n/locales"


def _messages(locale: str, file: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((LOCALES / locale / file).read_text(encoding="utf-8"))
    return data


@pytest.mark.parametrize(
    ("locale", "words"),
    [("zh-TW", ("已送出", "已儲存", "待處理")), ("en", ("Submitted", "Saved", "Pending"))],
)
def test_the_page_and_the_search_use_the_same_words(
    locale: str, words: tuple[str, str, str]
) -> None:
    shared = _messages(locale, "common.json")["annotation"]["status"]
    own = _messages(locale, "annotationList.json")["table"]["statuses"]
    page = (shared["submitted"], shared["saved"], own["pending"])

    found = {STATUS_OF[state]: name for state, name in item_status_names(locale).items()}

    assert page == words
    assert (found["submitted"], found["saved"], found["pending"]) == words
    assert len(found) == 3


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
def test_a_reviewer_searches_for_what_his_page_shows(locale: str) -> None:
    """The state with its note, and an annotator with his code (change reviewer-list-rows D8)."""
    page = _messages(locale, "annotationWorkspace.json")["review"]
    notes = _messages(locale, "annotationList.json")["review"]["notes"]

    # The pill is the workspace's name of the state with the list's own note behind a dot.
    assert dict(unit_state_names(locale)) == {
        state: " · ".join([page["state"][state], *([notes[state]] if state in notes else [])])
        for state in ("pending", "disputed", "finalized")
    }
    assert set(notes) == {"disputed", "finalized"}
    for name in ("王小明", None):
        shown = page["nameWithCode"].replace("{{name}}", name or page["deleted"])
        assert annotator_words(name, "K7QX3M", locale, with_code=True) == shown.replace(
            "{{code}}", "K7QX3M"
        )
