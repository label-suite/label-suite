"""Unit tests of the turns of a dialogue (spec annotation-workspace-access "對話串只顯示設定指到的子
欄位", annotation-dialogue "一則發言一列而且全部都在", "回覆另一則的縮排一層").

``tests/contracts/item_turn_cases.json`` has the values and what becomes of them.
"""

import json
import time
from pathlib import Path
from typing import Any

import pytest

from app.modules.dataset.reading_rules import JS_WHITESPACE
from app.modules.task.item_turns import BLANKS, ItemTurn, item_turns, turn_places
from tests.support.frozen_settings import as_stored

CASES: list[dict[str, Any]] = as_stored(
    (Path(__file__).parents[2] / "contracts" / "item_turn_cases.json").read_text("utf-8")
)["cases"]
DIALOGUES = [each for each in CASES if each["thread"] is not None and not each["isPair"]]
THREAD = {"column": "talk", "text": "text", "speaker": "who", "turn_id": "no", "reply_to": "to"}


def _told(turns: tuple[ItemTurn, ...] | None) -> list[dict[str, Any]] | None:
    if turns is None:
        return None
    return [
        {
            "text": each.text,
            "speaker": each.speaker,
            "number": each.number,
            "replyTo": each.reply_to,
        }
        for each in turns
    ]


@pytest.mark.parametrize("case", [pytest.param(each, id=each["name"]) for each in DIALOGUES])
def test_every_dialogue_of_the_shared_list(case: dict[str, Any]) -> None:
    turns = item_turns(case["thread"], case["values"]["talk"])

    assert _told(turns) == case["fields"][0]["turns"]
    assert "CANARY" not in json.dumps(_told(turns))


def test_blanks_are_those_a_browser_trims() -> None:
    """The dataset module keeps the same list, which cannot be imported from there."""
    assert set(BLANKS) == set(JS_WHITESPACE)


def test_a_dialogue_without_any_text_builds_no_turn() -> None:
    """Scenario: 整串沒有文字只寫一次沒有內容: one MiB is about 524,000 elements."""
    started = time.perf_counter()

    values: list[object] = [[1] * 524_000, [{}] * 340_000, [{"no": 1, "who": "A"}] * 40_000]
    for value in values:
        assert item_turns(THREAD, value) == ()

    assert time.perf_counter() - started < 5


def test_a_last_text_brings_every_turn_back() -> None:
    """Scenario: 只有一則有文字就照常列出."""
    turns = item_turns(THREAD, [*[1] * 9_999, {"text": "last"}])

    assert turns is not None
    assert (len(turns), turns[0].number, turns[-1].text) == (10_000, "1", "last")


def test_twenty_thousand_turns_are_not_compared_with_each_other() -> None:
    """Comparing each with each would take minutes, so the limit does not depend on the machine."""
    value = [{"no": f"n{at}", "text": "x", "to": f"n{at - 1}"} for at in range(20_000)]
    started = time.perf_counter()

    turns = item_turns(THREAD, value)

    assert turns is not None
    assert time.perf_counter() - started < 5
    assert (turns[0].reply_to, turns[1].reply_to, turns[-1].reply_to) == (None, "n0", "n19998")


def test_a_place_is_found_by_a_number_that_is_there_once() -> None:
    turns = item_turns(
        THREAD, as_stored('[{"no": 7, "text": "a"}, {"text": "b"}, {"no": "x"}, {"no": "x"}]')
    )

    assert turns is not None
    assert turn_places(turns) == {"7": 1, "2": 2}


def test_half_a_character_is_replaced_like_everywhere_else() -> None:
    value = as_stored(r'[{"text": "a\ud800", "who": "\udc00", "no": "\ud800"}]')

    assert item_turns(THREAD, value) == (ItemTurn("a�", "�", "�", None),)


def test_a_turn_does_not_print_its_content() -> None:
    turns = item_turns(THREAD, [{"text": "CANARY", "who": "CANARY", "no": "CANARY"}])

    assert "CANARY" not in repr(turns)
