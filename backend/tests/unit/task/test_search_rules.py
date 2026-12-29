"""What makes an item match a search, and one page of the matches (annotator-list-view D5).

Spec 04-01 §篩選與搜尋 第 17、22 條.
"""

import json
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from app.modules.task.search_rules import (
    PageCut,
    RowRule,
    annotator_words,
    known_zone,
    needle_of,
    unit_state_names,
    written_time,
)

TIMES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "list_time_cases.json").read_text("utf-8")
)["cases"]
SENT = datetime(2026, 12, 22, 23, 30, tzinfo=UTC)
TAIPEI, NEW_YORK = ZoneInfo("Asia/Taipei"), ZoneInfo("America/New_York")


def _rule(typed: str, *, locale: str = "zh-TW", zone: ZoneInfo = TAIPEI) -> RowRule:
    needle = needle_of(typed)
    assert needle is not None
    return RowRule.of(needle, locale=locale, zone=zone)


# What was typed


@pytest.mark.parametrize("typed", [None, "", " ", "\t \n", "　"])
def test_only_blanks_are_no_search(typed: str | None) -> None:
    assert needle_of(typed) is None


def test_what_was_typed_is_written_like_what_is_stored() -> None:
    assert needle_of("  Apple Pie ") == "apple pie"
    assert needle_of("ÀB%_\\") == "Àb%_\\"
    assert needle_of("a\x1eb") == "a�b"


# The status


@pytest.mark.parametrize(
    ("typed", "locale", "states"),
    [
        ("已送出", "zh-TW", {"submitted"}),
        ("已", "zh-TW", {"submitted", "draft"}),
        ("sUbMit", "en", {"submitted"}),
        ("Submitted", "zh-TW", set()),
        ("已送出", "en", set()),
        ("draft", "en", set()),
        ("submitted saved", "en", set()),
    ],
)
def test_the_status_is_compared_as_the_page_writes_it(
    typed: str, locale: str, states: set[str]
) -> None:
    """Scenario: 搜尋照畫面上的字、不分大小寫 (2)–(4), the rule."""
    assert _rule(typed, locale=locale).states == states


@pytest.mark.parametrize(
    ("typed", "locale", "states"),
    [
        ("待審", "zh-TW", {"pending"}),
        ("爭議中 · 未定稿", "zh-TW", {"disputed"}),
        ("未定稿", "zh-TW", {"disputed"}),
        ("已鎖定", "zh-TW", {"finalized"}),
        ("定稿", "zh-TW", {"disputed", "finalized"}),
        ("待仲裁", "zh-TW", set()),
        ("pending REVIEW", "en", {"pending"}),
        ("not finalized", "en", {"disputed"}),
        ("locked", "en", {"finalized"}),
        ("finalized", "en", {"disputed", "finalized"}),
        ("已鎖定", "en", set()),
        ("已送出", "zh-TW", set()),
    ],
)
def test_the_state_of_a_unit_is_compared_with_everything_its_label_says(
    typed: str, locale: str, states: set[str]
) -> None:
    """Scenario: 審核員搜得到姓名與狀態的註記 (2), (3), the rule."""
    needle = needle_of(typed)
    assert needle is not None
    rule = RowRule.of(needle, locale=locale, zone=TAIPEI, names_of=unit_state_names)

    assert rule.states == states


# The annotator


@pytest.mark.parametrize(
    ("name", "code", "locale", "with_code", "words"),
    [
        ("王小明", None, "zh-TW", True, "王小明"),
        ("王小明", "A1B2C3", "zh-TW", True, "王小明 #A1B2C3"),
        ("王小明", "A1B2C3", "zh-TW", False, "王小明"),
        (None, "A1B2C3", "zh-TW", True, "已刪除的使用者 #A1B2C3"),
        (None, "A1B2C3", "en", True, "Deleted user #A1B2C3"),
        (None, "A1B2C3", "zh-TW", False, ""),
    ],
)
def test_an_annotator_is_written_as_in_his_cell(
    name: str | None, code: str | None, locale: str, with_code: bool, words: str
) -> None:
    """Scenario: 看得到的短碼才搜得到, the words. Nothing is in an empty text (A-1)."""
    assert annotator_words(name, code, locale, with_code=with_code) == words


# The time


@pytest.mark.parametrize("case", TIMES, ids=[case["name"] for case in TIMES])
def test_a_time_is_written_as_the_page_does(case: dict[str, Any]) -> None:
    """Scenario: 日光節約前後照當時的時間."""
    zone = known_zone(case["timeZone"])
    assert zone is not None
    instant = datetime.fromisoformat(case["instant"])

    assert written_time(instant, zone) == case["expected"]
    assert _rule(case["expected"], zone=zone).is_in_time(instant)


def test_the_time_is_that_of_the_device() -> None:
    """Scenario: 用完成時間搜尋, the rule."""
    assert _rule("2026-12-23").is_in_time(SENT)
    assert _rule("23 07:3").is_in_time(SENT)
    assert not _rule("2026-12-23", zone=NEW_YORK).is_in_time(SENT)
    assert _rule("2026-12-22 18:30", zone=NEW_YORK).is_in_time(SENT)
    assert not _rule("2026-12-23 07:30:00").is_in_time(SENT)
    assert not _rule("2026-12-23").is_in_time(None)
    assert _rule("a").zone is None


@pytest.mark.parametrize(
    "name", ["Asia/Calcutta", "US/Pacific", "Europe/Kiev", "UTC", "Etc/GMT+8", "Asia/Taipei"]
)
def test_new_and_old_zone_names_are_known(name: str) -> None:
    zone = known_zone(name)
    assert zone is not None
    assert zone.key == name


@pytest.mark.parametrize(
    "name",
    ["Mars/Base", "", "Asia", "../../etc/passwd", "/etc/localtime", "right/UTC", "asia/taipei\x00"],
)
def test_anything_else_is_no_zone(name: str) -> None:
    assert known_zone(name) is None


# One page


def _cut(rows: Iterable[int], limit: int, offset: int) -> tuple[int, list[int]]:
    cut = PageCut[int](limit, offset)
    for row in rows:
        cut.add(row)
    return cut.total, cut.rows


def test_the_pages_hold_every_match_once_and_in_order() -> None:
    pages = [_cut(range(3, 48), 20, offset) for offset in (0, 20, 40, 60)]

    assert [total for total, _ in pages] == [45] * 4
    assert [n for _, page in pages for n in page] == list(range(3, 48))
    assert [len(page) for _, page in pages] == [20, 20, 5, 0]
    assert _cut([], 20, 0) == (0, [])
