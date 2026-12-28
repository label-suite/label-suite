"""The text an item is found by: the same rule as its summary (change annotator-list-view D2, D5).

Spec 04-01 §篩選與搜尋 第 17–21 條.
"""

import uuid
from typing import Any

import pytest

from app.modules.task.item_summary import (
    SEARCH_SEPARATOR,
    SearchEntry,
    numbers_searched,
    search_columns,
    search_entry,
    searchable,
    summarise,
)
from app.modules.task.task_settings_rules import StoredSettings
from tests.support.frozen_settings import THREAD, as_stored, settings_of

ITEM = uuid.UUID(int=1)
TEXT = settings_of({"review": "input"})
TWO = settings_of({"review": "input", "note": "input"})
TALK = settings_of({"talk": "input", "note": "input"}, thread=THREAD)


def _entry(
    config: StoredSettings, values: dict[str, Any], *, named: bool = False
) -> tuple[list[str], int | None, str | None]:
    entry = search_entry(config, ITEM, values, named=named)
    assert entry.item_id == ITEM
    return entry.text.split(SEARCH_SEPARATOR), entry.count, entry.count_kind


def _finds(config: StoredSettings, values: dict[str, Any], typed: str) -> bool:
    return searchable(typed) in search_entry(config, ITEM, values, named=False).text


# Which columns


def test_only_the_inputs_the_title_and_the_id_are_named() -> None:
    """Scenario: 搜尋不比對輸出欄位; nothing else is ever asked for."""
    roles: dict[str, Any] = {"ref": "evidence", "a": "input", "label": "output", "b": "input"}

    assert search_columns(settings_of(roles), named=False) == ("a", "b")
    assert search_columns(settings_of(roles), named=True) == ("id", "a", "b")
    assert search_columns(settings_of(roles, title="ref"), named=False) == ("ref", "a", "b")
    assert search_columns(settings_of(roles, title="label"), named=False) == ("a", "b")
    assert search_columns(settings_of(roles, title="memo"), named=False) == ("a", "b")


@pytest.mark.parametrize("role", ["input", "evidence", None])
@pytest.mark.parametrize("title", ["id", None])
def test_an_id_the_list_does_not_show_is_not_named(role: Any, title: str | None) -> None:
    """A list by position tells nothing about an ``id`` that some records have."""
    config = settings_of({"a": "input"} | ({"id": role} if role else {}), title=title)

    assert search_columns(config, named=False) == ("a",)
    assert search_columns(config, named=True) == ("id", "a")
    assert _entry(config, {"id": "CANARY-id", "a": "x"}) == (["x"], None, None)


def test_a_column_that_is_not_searched_is_ignored_even_when_it_is_given() -> None:
    config = settings_of({"a": "input", "label": "output", "ref": "evidence"})

    values = {"a": "x", "label": "CANARY-output", "ref": "CANARY-ref", "memo": "CANARY-memo"}
    assert _entry(config, values) == (["x"], None, None)


# The id


def test_the_whole_id_is_searched_not_only_what_is_shown() -> None:
    """Scenario: 搜尋照畫面上的字、不分大小寫 (5), the rule."""
    long = "a" * 245 + "zq-77"

    assert _entry(TEXT, {"id": long, "review": "x"}, named=True) == ([long, "x"], None, None)


def test_an_id_that_is_also_an_input_is_there_once() -> None:
    config = settings_of({"review": "input", "id": "input"})

    assert _entry(config, {"id": "7", "review": "x"}, named=True) == (["7", "x"], None, None)


@pytest.mark.parametrize("values", [{}, {"id": None}, {"id": ""}, {"id": ["CANARY-id"]}])
def test_an_item_without_the_id_all_should_have_is_a_fault(values: dict[str, Any]) -> None:
    with pytest.raises(LookupError) as caught:
        search_entry(TEXT, ITEM, values, named=True)
    assert "CANARY" not in str(caught.value)


# Every input, not only the one the item is summed up by


def test_every_input_with_a_text_is_searched() -> None:
    config = settings_of({"a": "input", "b": "input", "c": "input", "d": "input"})
    values = {"a": as_stored("1.50"), "b": " ", "c": "台積電", "d": True}

    assert _entry(config, values) == (["1.50", "台積電", "true"], None, None)


def test_no_word_is_put_together_from_two_columns() -> None:
    """Scenario: 不會跨欄位湊出一個詞."""
    assert not _finds(TWO, {"review": "台積", "note": "電"}, "台積電")
    talk = {"talk": [{"text": "早"}, {"text": "安"}]}
    assert not _finds(TALK, talk, "早安")


def test_the_whole_text_is_searched_not_only_the_summary() -> None:
    """Scenario: 搜尋照畫面上的字、不分大小寫 (6), the rule."""
    assert _finds(TEXT, {"review": "x" * 1_197 + "結尾語"}, "結尾語")


# Lists and objects


@pytest.mark.parametrize(
    ("stored", "count", "kind"),
    [
        ('[{"text": "CANARY-a"}, {"text": "b"}]', 2, "items"),
        ('["CANARY-a"]', 1, "items"),
        ('{"CANARY-key": "CANARY-a", "b": 1, "c": 2}', 3, "fields"),
    ],
)
def test_a_list_or_an_object_has_no_text_but_a_count(stored: str, count: int, kind: str) -> None:
    """Scenario: 摘要不出現佔位字串. No placeholder, no key and nothing inside can be found."""
    assert _entry(TEXT, {"review": as_stored(stored)}) == ([""], count, kind)


def test_only_the_count_that_is_the_summary_is_kept() -> None:
    values: dict[str, Any] = {"review": "words", "note": [1, 2]}

    assert _entry(TWO, values) == (["words"], None, None)
    assert _entry(TWO, {**values, "review": None}) == ([""], 2, "items")
    assert _entry(TWO, {"review": [1, 2, 3], "note": "words"}) == (["words"], 3, "items")
    assert summarise(TWO, {"review": [1, 2, 3], "note": "words"}, "en", allow_id=True).text == (
        "3 items"
    )


@pytest.mark.parametrize("stored", ["null", "[]", "{}", '""'])
def test_a_value_without_anything_gives_nothing(stored: str) -> None:
    assert _entry(TEXT, {"review": as_stored(stored)}) == ([""], None, None)
    assert _entry(TEXT, {}) == ([""], None, None)


# Threads


def test_every_turn_is_its_speaker_and_its_text_without_a_colon() -> None:
    """Scenario: 用發言者名稱搜得到, the rule."""
    talk = [
        {"speaker": "客人", "text": "想改訂位時間", "no": 1, "mood": "CANARY-mood"},
        {"speaker": " ", "text": "@老闆 在嗎"},
        {"speaker": as_stored("1.0"), "text": "好"},
    ]

    assert _entry(TALK, {"talk": talk, "note": "n"}) == (
        ["客人想改訂位時間", "@老闆 在嗎", "1.0好", "n"],
        None,
        None,
    )
    assert _finds(TALK, {"talk": talk}, "客人想改")
    assert not _finds(TALK, {"talk": talk}, "客人：")


def test_a_blank_first_turn_does_not_hide_the_others() -> None:
    """Scenario: 用發言者名稱搜得到: such a thread is no summary, and is still searched."""
    talk = [{"speaker": "A", "text": " "}, {"text": ""}, {"speaker": "王小明", "text": "你好"}]

    assert summarise(TALK, {"talk": talk}, "en", allow_id=True).text is None
    assert _entry(TALK, {"talk": talk}) == (["a ", "王小明你好"], None, None)


def test_a_thread_with_a_turn_that_has_no_text_is_only_counted() -> None:
    talk = [{"speaker": "CANARY-a", "text": "CANARY-b"}, {"speaker": "B"}]

    assert _entry(TALK, {"talk": talk}) == ([""], 2, "items")


def test_a_thread_column_that_is_one_text_is_that_text() -> None:
    assert _entry(TALK, {"talk": "想改訂位時間"}) == (["想改訂位時間"], None, None)
    assert _entry(TALK, {"talk": {"text": "CANARY-whole"}}) == ([""], None, None)


# How it is written


def test_only_the_letters_a_to_z_lose_their_case() -> None:
    assert searchable("Apple PIE ÀÉ İ ẞ Σ ＡＢ") == "apple pie ÀÉ İ ẞ Σ ＡＢ"


def test_characters_a_database_or_the_separator_needs_are_replaced() -> None:
    odd = "a\x00b" + SEARCH_SEPARATOR + "c\ud83dd\ude00e\nf\U0001f600"

    assert searchable(odd) == "a�b�c�d�e\nf\U0001f600"
    assert _entry(TWO, {"review": odd, "note": "n"})[0] == [searchable(odd), "n"]


def test_no_text_is_in_a_repr() -> None:
    entry = search_entry(TEXT, ITEM, {"review": "CANARY-text"}, named=False)

    assert isinstance(entry, SearchEntry)
    assert "CANARY" not in repr(entry).upper()


# Which items need the spelling of their numbers


@pytest.mark.parametrize(
    ("values", "needed"),
    [
        ({"id": 1.0, "note": "x"}, {"id"}),
        ({"talk": "x", "note": 1.1}, {"note"}),
        ({"talk": 1.1}, {"talk"}),
        ({"talk": [{"text": "hi"}, {"text": "hi", "speaker": 1.0}]}, {"talk"}),
        ({"talk": [{"text": "hi", "no": 1.0}], "note": [1.0] * 5}, set()),
        ({"note": {"a": 1.0, "speaker": 2.0}}, set()),
        ({"note": [{"speaker": 2.0}]}, set()),
        ({"note": "text", "talk": None}, set()),
        ({}, set()),
    ],
)
def test_only_a_number_that_is_searched_needs_its_spelling(
    values: dict[str, object], needed: set[str]
) -> None:
    """A number after the one that sums the item up counts too, unlike for a summary."""
    assert numbers_searched(TALK, values) == needed
