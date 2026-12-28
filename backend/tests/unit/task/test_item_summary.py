"""The label and the summary an item is shown by.

Spec 04-01 §標記員視圖的清單 第 1、31 條, Q45; §文本摘要怎麼來 第 26–29、34、36 條.
"""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.item_summary import (
    SAMPLE_LABEL_MAX_LENGTH,
    SUMMARY_MAX_LENGTH,
    ItemSummary,
    PickedText,
    RunItem,
    Turn,
    numbers_shown,
    pick_text,
    sample_label,
    summarise,
    summary_columns,
)
from app.modules.task.task_settings_rules import StoredSettings
from tests.support.frozen_settings import THREAD, as_stored, settings_of

ITEM = RunItem(item_id=uuid.UUID(int=1), position=7)
CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "list_title_cases.json").read_text("utf-8")
)["cases"]
TEXT = settings_of({"review": "input"})
TALK = settings_of({"talk": "input", "note": "input"}, thread=THREAD)
NOTHING = ItemSummary(text=None, turn_count=None, speaker_count=None)


def test_without_an_id_the_label_is_the_position() -> None:
    assert sample_label(ITEM, None) == "7"


@pytest.mark.parametrize(
    ("stored", "label"),
    [
        ('"ASP-012"', "ASP-012"),
        ('" ASP 012 "', " ASP 012 "),
        ("1.10", "1.10"),
        ("0", "0"),
        ("1E5", "1E5"),
        ("true", "true"),
        ("false", "false"),
    ],
)
def test_a_value_is_shown_as_the_file_has_it(stored: str, label: str) -> None:
    assert sample_label(ITEM, {"id": as_stored(stored)}) == label


def test_two_hundred_code_points_are_kept_and_the_rest_is_cut() -> None:
    """Scenario: 編號的長度."""
    kept = "x" * (SAMPLE_LABEL_MAX_LENGTH - 1) + "\U0001f600"

    assert len(kept) == 200
    assert sample_label(ITEM, {"id": kept}) == kept
    assert sample_label(ITEM, {"id": kept + "y"}) == kept + "…"


def test_an_integer_of_five_thousand_digits_is_cut_like_a_text() -> None:
    assert sample_label(ITEM, {"id": as_stored("9" * 5000)}) == "9" * 200 + "…"


def test_half_a_character_does_not_break_the_response() -> None:
    label = sample_label(ITEM, {"id": as_stored(r'"a\ud800b"')})

    assert label == "a\ufffdb"
    label.encode("utf-8")


@pytest.mark.parametrize("values", [{}, {"id": None}, {"id": ""}, {"id": ["a"]}, {"id": {"a": 1}}])
def test_an_item_without_the_id_all_should_have_is_a_fault(values: dict[str, object]) -> None:
    """It never falls back to the position: one list has one kind of label."""
    with pytest.raises(LookupError) as caught:
        sample_label(ITEM, values)
    assert "a" not in str(caught.value).split()


def _text(
    config: StoredSettings,
    values: dict[str, object],
    locale: str = "zh-TW",
    *,
    allow_id: bool = True,
) -> str | None:
    return summarise(config, values, locale, allow_id=allow_id).text


# Which column


def test_the_title_comes_first_and_then_the_inputs_in_order() -> None:
    config = settings_of(
        {"a": "input", "ref": "evidence", "b": "input", "label": "output"}, title="ref"
    )

    assert summary_columns(config, allow_id=True) == ("ref", "a", "b")
    assert _text(config, {"ref": "R", "a": "A", "b": "B"}) == "R"
    assert _text(config, {"ref": "", "a": None, "b": "B"}) == "B"


def test_the_inputs_follow_the_declared_order() -> None:
    config = settings_of({"1": "input", "2": "input"}, order=["2", "1"])

    assert _text(config, {"1": "one", "2": "two"}) == "two"


@pytest.mark.parametrize(
    ("role", "title"), [("output", "label"), ("output", "id"), ("unused", "source")]
)
def test_a_title_that_is_not_allowed_is_not_even_named(role: Any, title: str) -> None:
    """§文本摘要怎麼來 第 26 條第 2 小點: as if there was no title, and never read."""
    roles = {"review": "input"} | ({title: role} if role == "output" else {})
    config = settings_of(roles, title=title)

    assert summary_columns(config, allow_id=True) == ("review",)
    assert _text(config, {"review": "text", title: "CANARY-title"}) == "text"


def test_an_id_without_a_role_can_be_the_title() -> None:
    config = settings_of({"review": "input"}, title="id")

    assert _text(config, {"id": as_stored("1.10"), "review": "text"}) == "1.10"


# Without the id: scenario 標記員的摘要不顯示 id


@pytest.mark.parametrize(
    ("config", "columns"),
    [
        (settings_of({"review": "input"}), ("review",)),
        (settings_of({"review": "input"}, title="id"), ()),
        (settings_of({"id": "input", "review": "input"}), ("review",)),
        (settings_of({"id": "evidence", "review": "input"}), ("review",)),
    ],
    ids=["no-role", "title", "input", "evidence"],
)
def test_without_the_id_it_is_neither_named_nor_shown(
    config: StoredSettings, columns: tuple[str, ...]
) -> None:
    values: dict[str, object] = {"id": "absa-001", "review": ""}

    assert summary_columns(config, allow_id=False) == columns
    assert summarise(config, values, "en", allow_id=False) == NOTHING


def test_a_title_that_is_the_id_is_not_replaced_by_another_column() -> None:
    config = settings_of({"review": "input"}, title="id")

    assert summarise(config, {"id": "absa-001", "review": "x"}, "en", allow_id=False) == NOTHING


# The text of a value


@pytest.mark.parametrize(
    ("stored", "text"),
    [
        ('"  two\\nlines "', "  two\nlines "),
        ("1.10", "1.10"),
        ("1e400", "1e400"),
        ("-0", "-0"),
        ("true", "true"),
        ("false", "false"),
    ],
)
def test_a_plain_value_is_its_own_text(stored: str, text: str) -> None:
    assert summarise(TEXT, {"review": as_stored(stored)}, "en", allow_id=True) == ItemSummary(
        text=text, turn_count=None, speaker_count=None
    )


@pytest.mark.parametrize("stored", ['""', '" \\n "', "null", "[]", "{}"])
def test_an_empty_value_gives_no_text(stored: str) -> None:
    assert summarise(TEXT, {"review": as_stored(stored)}, "en", allow_id=True) == NOTHING
    assert summarise(TEXT, {}, "en", allow_id=True) == NOTHING


@pytest.mark.parametrize(
    ("stored", "chinese", "english"),
    [
        ("[" + ",".join("1" * 12) + "]", "12 筆資料", "12 items"),
        ('[{"text": "CANARY-inside"}]', "1 筆資料", "1 item"),
        ('{"a": 1, "text": "CANARY-inside"}', "2 個欄位", "2 fields"),
        ('{"a": 1}', "1 個欄位", "1 field"),
    ],
)
def test_a_nested_value_is_counted_in_the_language_of_the_request(
    stored: str, chinese: str, english: str
) -> None:
    """Scenario: 摘要的語言; and no column or key is picked by its name (第 28 條)."""
    values = {"review": as_stored(stored)}

    assert summarise(TEXT, values, "zh-TW", allow_id=False) == ItemSummary(chinese, None, None)
    assert summarise(TEXT, values, "en", allow_id=False) == ItemSummary(english, None, None)


# Threads


def _talk(*turns: object) -> dict[str, object]:
    return {"talk": list(turns)}


def test_a_thread_shows_its_first_turn_and_counts_turns_and_speakers() -> None:
    values = _talk(
        {"speaker": "客人", "text": "想改訂位時間"},
        {"speaker": "店員", "text": "好的"},
        {"speaker": "客人", "text": ""},
        {"speaker": " ", "text": "@老闆 在嗎"},
    )

    assert summarise(TALK, values, "zh-TW", allow_id=False) == ItemSummary(
        "客人：想改訂位時間", 4, 2
    )
    assert summarise(TALK, values, "en", allow_id=False) == ItemSummary("客人: 想改訂位時間", 4, 2)


@pytest.mark.parametrize("speaker", [None, "", "  ", {"name": "CANARY-speaker"}])
def test_a_thread_without_any_speaker_has_no_prefix_and_no_count(speaker: object) -> None:
    values = _talk({"speaker": speaker, "text": "hello"}, {"text": "you"})

    assert summarise(TALK, values, "en", allow_id=False) == ItemSummary("hello", 2, None)


def test_a_thread_whose_settings_name_no_speaker_does_not_count_them() -> None:
    config = settings_of({"talk": "input"}, thread={**THREAD, "speaker": None})

    values = _talk({"speaker": "CANARY-speaker", "text": "hello"})
    assert summarise(config, values, "en", allow_id=False) == ItemSummary("hello", 1, None)


def test_a_thread_whose_first_text_is_empty_gives_way_to_the_next_input() -> None:
    values = _talk({"speaker": "A", "text": ""}, {"text": "later"}) | {"note": "a note"}

    assert summarise(TALK, values, "en", allow_id=False) == ItemSummary("a note", None, None)


@pytest.mark.parametrize(
    "turn", ["CANARY-bare", {"text": as_stored("1.10")}, {"text": ["CANARY-list"]}, {"other": "x"}]
)
def test_a_thread_with_a_turn_that_has_no_text_is_only_counted(turn: object) -> None:
    """第 27 條: the text of the first turn needs a text in every turn."""
    values = _talk({"speaker": "A", "text": "hello"}, turn)

    assert summarise(TALK, values, "en", allow_id=False) == ItemSummary("2 items", None, None)


@pytest.mark.parametrize(
    "stored", ['{"text": "CANARY-whole"}', '[["CANARY-nested"]]', '["CANARY-a"]', "[]", "null"]
)
def test_a_thread_column_of_another_shape_is_like_one_without_a_value(stored: str) -> None:
    """Scenario: 對話串只顯示指到的子欄位, the half of the left column."""
    assert summarise(TALK, {"talk": as_stored(stored)}, "en", allow_id=False) == NOTHING


@pytest.mark.parametrize(
    ("stored", "text"), [('"想改訂位時間"', "想改訂位時間"), ("1.10", "1.10"), ("true", "true")]
)
def test_a_thread_column_that_is_one_text_is_that_text(stored: str, text: str) -> None:
    """Scenario: 對話串的欄位整欄就是文字, the half of the left column."""
    assert summarise(TALK, {"talk": as_stored(stored)}, "en", allow_id=False) == ItemSummary(
        text, None, None
    )


def test_the_list_of_another_column_is_no_thread() -> None:
    values: dict[str, object] = {"talk": None, "note": [{"speaker": "A", "text": "CANARY-x"}]}

    assert summarise(TALK, values, "en", allow_id=False) == ItemSummary("1 item", None, None)


# The length


def test_a_thousand_code_points_are_kept_and_the_rest_is_cut() -> None:
    """Scenario: 摘要的長度."""
    kept = "x" * (SUMMARY_MAX_LENGTH - 1) + "\U0001f600"

    assert len(kept) == 1000
    assert _text(TEXT, {"review": kept}) == kept
    assert _text(TEXT, {"review": kept + "y"}) == kept + "…"
    assert _text(TEXT, {"review": "9" * 1001}) == "9" * 1000 + "…"


def test_half_a_character_does_not_break_the_summary() -> None:
    assert _text(TEXT, {"review": as_stored(r'"a\ud800b"')}) == "a\ufffdb"


# Picking on its own: what #1338 will store


def test_picking_keeps_the_whole_text_and_knows_no_language() -> None:
    long = "x" * 5000

    assert pick_text(TEXT, {"review": long}, allow_id=True) == PickedText("review", text=long)
    assert pick_text(TEXT, {"review": ["a", "b"]}, allow_id=True) == PickedText("review", items=2)
    assert pick_text(TEXT, {"review": {"a": "b"}}, allow_id=True) == PickedText("review", fields=1)
    assert pick_text(TEXT, {"review": None}, allow_id=True) is None
    assert pick_text(
        TALK, _talk({"speaker": "A", "text": long}, {"text": ""}), allow_id=True
    ) == PickedText("talk", turns=(Turn("A", long), Turn(None, "")))


def test_no_text_is_in_a_repr() -> None:
    values = _talk({"speaker": "CANARY-speaker", "text": "CANARY-text"})

    assert "CANARY" not in repr(pick_text(TALK, values, allow_id=False))
    assert "CANARY" not in repr(summarise(TALK, values, "en", allow_id=False))


# Which items need the spelling of their numbers


@pytest.mark.parametrize(
    ("values", "shown"),
    [
        ({"note": 1.1}, {"note"}),
        ({"talk": 1.1, "note": "x"}, {"talk"}),
        ({"talk": [{"text": "hi", "speaker": 1.0}]}, {"talk"}),
        ({"talk": [{"text": "hi", "speaker": "A"}], "note": 1.1}, set()),
        ({"talk": [{"text": "hi", "no": 1.0}]}, set()),
        ({"talk": None, "note": [1.0] * 5}, set()),
        ({"note": {"a": 1.0, "b": [2.0]}}, set()),
        ({"note": [[1.0], [[2.0]]]}, set()),
        ({"talk": [{"text": "", "speaker": 1.0}], "note": 1.1}, {"talk", "note"}),
        ({"note": "text"}, set()),
        ({}, set()),
    ],
)
def test_only_a_number_that_is_shown_itself_needs_its_spelling(
    values: dict[str, object], shown: set[str]
) -> None:
    """A list of numbers is only counted, so nothing asks to decode it a second time (#1279)."""
    assert numbers_shown(TALK, values, allow_id=True) == shown


# The cases shared with the preview of the New Task page


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_every_shared_case_has_the_expected_text(case: dict[str, Any]) -> None:
    """Scenario: 預覽和標記清單的摘要相同, the half of the list."""
    roles = {name: role for name, role in case["roles"].items() if role}
    config = settings_of(roles, thread=case["thread"], order=list(case["roles"]))
    values = as_stored(case["record"])
    expected = case["expected"] or {"zh-TW": None, "en": None}

    assert {locale: _text(config, values, locale) for locale in expected} == expected
