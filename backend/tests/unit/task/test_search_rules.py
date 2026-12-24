"""What makes an item match a search, and one page of the matches (annotator-list-view D5).

Spec 04-01 §篩選與搜尋 第 17、22 條.
"""

import json
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from app.modules.task.search_rules import (
    LightRow,
    PageCut,
    RowRule,
    known_zone,
    needle_of,
    written_time,
)

TIMES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "list_time_cases.json").read_text("utf-8")
)["cases"]
SENT = datetime(2026, 12, 22, 23, 30, tzinfo=UTC)
TAIPEI, NEW_YORK = ZoneInfo("Asia/Taipei"), ZoneInfo("America/New_York")


def _row(
    position: int = 1, state: str = "pending", submitted_at: datetime | None = None
) -> LightRow:
    return LightRow(
        assignment_id=uuid.UUID(int=position),
        item_id=uuid.UUID(int=1_000 + position),
        position=position,
        state=state,
        submitted_at=submitted_at,
        has_text=True,
    )


def _matches(
    typed: str,
    row: LightRow,
    *,
    locale: str = "zh-TW",
    zone: ZoneInfo = TAIPEI,
    by_position: bool = False,
) -> bool:
    needle = needle_of(typed)
    assert needle is not None
    return RowRule.of(needle, locale=locale, zone=zone, by_position=by_position).matches(row)


# What was typed


@pytest.mark.parametrize("typed", [None, "", " ", "\t \n", "　"])
def test_only_blanks_are_no_search(typed: str | None) -> None:
    assert needle_of(typed) is None


def test_what_was_typed_is_written_like_what_is_stored() -> None:
    assert needle_of("  Apple Pie ") == "apple pie"
    assert needle_of("ÀB%_\\") == "Àb%_\\"
    assert needle_of("a\x1eb") == "a�b"


# The status and the position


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
    found = {
        state
        for state in ("submitted", "draft", "pending")
        if _matches(typed, _row(state=state), locale=locale)
    }

    assert found == states


def test_the_position_counts_only_in_a_list_that_shows_it() -> None:
    """Scenario: 用列號的清單搜得到列號, the rule."""
    found = [n for n in range(1, 100) if _matches("7", _row(n), by_position=True)]

    assert found == [n for n in range(1, 100) if "7" in str(n)]
    assert not _matches("7", _row(7))


# The time


@pytest.mark.parametrize("case", TIMES, ids=[case["name"] for case in TIMES])
def test_a_time_is_written_as_the_page_does(case: dict[str, Any]) -> None:
    """Scenario: 日光節約前後照當時的時間."""
    zone = known_zone(case["timeZone"])
    assert zone is not None
    instant = datetime.fromisoformat(case["instant"])

    assert written_time(instant, zone) == case["expected"]
    row = _row(state="submitted", submitted_at=instant)
    assert _matches(case["expected"], row, zone=zone)


def test_the_time_is_that_of_the_device() -> None:
    """Scenario: 用完成時間搜尋, the rule."""
    row = _row(state="submitted", submitted_at=SENT)

    assert _matches("2026-12-23", row)
    assert _matches("23 07:3", row)
    assert not _matches("2026-12-23", row, zone=NEW_YORK)
    assert _matches("2026-12-22 18:30", row, zone=NEW_YORK)
    assert not _matches("2026-12-23 07:30:00", row)
    assert not _matches("2026-12-23", _row(state="pending"))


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


def _cut(rows: Iterable[LightRow], limit: int, offset: int) -> tuple[int, list[int]]:
    cut = PageCut(limit, offset)
    for row in rows:
        cut.add(row)
    return cut.total, [row.position for row in cut.rows]


def test_the_pages_hold_every_match_once_and_in_order() -> None:
    rows = [_row(n) for n in range(3, 3 + 45)]
    pages = [_cut(rows, 20, offset) for offset in (0, 20, 40, 60)]

    assert [total for total, _ in pages] == [45] * 4
    assert [n for _, page in pages for n in page] == list(range(3, 48))
    assert [len(page) for _, page in pages] == [20, 20, 5, 0]
    assert _cut([], 20, 0) == (0, [])
