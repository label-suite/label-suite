"""The fields of a question: which ones, in which order, and how a value becomes text.

Spec annotation-workspace-access 「題目只有輸入與背景參考」「對話串只顯示設定指到的子欄位」
「很大的內容仍然全文讀得到」 (#1279).
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.item_fields import (
    INDENTED_JSON_MAX_BYTES,
    ItemField,
    content_columns,
    item_fields,
)
from app.modules.task.task_settings_rules import StoredSettings
from tests.support.frozen_settings import THREAD, as_stored, settings_of

QUESTION = settings_of(
    {"review": "input", "restaurant": "evidence", "label": "output"}, title="source"
)
ONE = settings_of({"talk": "input"})
TALK = settings_of({"talk": "input"}, thread=THREAD)


def _fields(config: StoredSettings, values: dict[str, object]) -> list[tuple[str, str, str, str]]:
    return [
        (each.name, each.role, each.format, each.text)
        for each in item_fields(content_columns(config), values)
    ]


def _one(config: StoredSettings, value: object) -> tuple[str, str]:
    [(_, _, form, text)] = _fields(config, {"talk": value})
    return form, text


# Which fields


def test_only_inputs_and_references_are_columns_of_a_question() -> None:
    """Scenario: 題目拿得到的."""
    assert [(column.name, column.role) for column in content_columns(QUESTION)] == [
        ("review", "input"),
        ("restaurant", "evidence"),
    ]
    assert _fields(
        QUESTION,
        {
            "review": "good",
            "restaurant": {"city": "臺北"},
            "label": "CANARY-output",
            "source": "CANARY-unused",
        },
    ) == [
        ("review", "input", "text", "good"),
        ("restaurant", "evidence", "json", '{\n  "city": "臺北"\n}'),
    ]


def test_the_fields_follow_the_declared_order() -> None:
    roles: Any = {"1": "input", "2": "input", "ref": "evidence", "review_text": "input"}
    order = ["2", "1", "review_text", "ref"]

    assert [c.name for c in content_columns(settings_of(roles, order=order))] == order
    assert [c.name for c in content_columns(settings_of(roles))] == list(roles)


def test_the_output_types_make_no_difference() -> None:
    """Hard Rule 5: an output type nobody has heard of changes nothing."""
    roles: Any = {"review": "input"}
    values: dict[str, object] = {"review": [True]}

    assert _fields(settings_of(roles, outputs=["a_new_type", "another"]), values) == _fields(
        settings_of(roles, outputs=[]), values
    )


@pytest.mark.parametrize("values", [{}, {"restaurant": None}, {"restaurant": ""}])
def test_a_field_without_a_value_is_always_the_same_empty_text(values: dict[str, object]) -> None:
    """Scenario: 沒有值的欄位."""
    assert _fields(QUESTION, {"review": "x", **values}) == [
        ("review", "input", "text", "x"),
        ("restaurant", "evidence", "text", ""),
    ]


# Values as text


@pytest.mark.parametrize(
    ("stored", "text"),
    [
        (r'"  two\nlines\t\u0000 "', "  two\nlines\t\0 "),
        ("1.10", "1.10"),
        ("1e400", "1e400"),
        ("-0", "-0"),
        ("9" * 5000, "9" * 5000),
        ("true", "true"),
        ("false", "false"),
        (r'"a\ud800b\udfff"', "a�b�"),
        (r'"😀"', "\U0001f600"),
    ],
    ids=["text", "decimal", "huge", "minus zero", "long", "true", "false", "half", "emoji"],
)
def test_a_plain_value_is_shown_as_the_file_has_it(stored: str, text: str) -> None:
    """Scenario: 文字與數字照檔案的寫法."""
    assert _one(ONE, as_stored(stored)) == ("text", text)


def test_a_text_of_one_megabyte_is_whole() -> None:
    text = "字" * 349_525

    assert _one(ONE, text) == ("text", text)


@pytest.mark.parametrize(
    "stored",
    [
        "[]",
        "{}",
        '[1,"a",null,true,false,[],[{}]]',
        '{"b": 1, "a": [{"x": {"y": []}}, [[2]]], "臺": "\\"\\\\\\n\\u0000\\u2028"}',
    ],
)
def test_a_nested_value_is_written_like_any_json_with_two_spaces(stored: str) -> None:
    assert _one(ONE, as_stored(stored)) == (
        "json",
        json.dumps(json.loads(stored), indent=2, ensure_ascii=False),
    )


def test_nested_numbers_keep_their_spelling_and_get_no_quotes() -> None:
    stored = as_stored(r'{"n": [4.10, 1e400, -0], "s": "4.10", "h\ud800": "\udc00"}')

    assert _one(ONE, stored) == (
        "json",
        '{\n  "n": [\n    4.10,\n    1e400,\n    -0\n  ],\n  "s": "4.10",\n  "h�": "�"\n}',
    )


# Threads


CASES: list[dict[str, Any]] = as_stored(
    (Path(__file__).parents[2] / "contracts" / "item_turn_cases.json").read_text("utf-8")
)["cases"]


@pytest.mark.parametrize("case", [pytest.param(each, id=each["name"]) for each in CASES])
def test_every_value_of_the_shared_list(case: dict[str, Any]) -> None:
    """Scenarios: 對話串只顯示指到的子欄位; 沒有物件的清單可以在原文上圈選 (what is given)."""
    names = ["", ""] if case["isPair"] else []
    config = settings_of(case["columns"], thread=case["thread"], item_names=names)

    told = [
        {
            "name": each.name,
            "role": each.role,
            "format": each.format,
            "text": each.text,
            "turns": None
            if each.turns is None
            else [
                {
                    "text": turn.text,
                    "speaker": turn.speaker,
                    "number": turn.number,
                    "replyTo": turn.reply_to,
                }
                for turn in each.turns
            ],
        }
        for each in item_fields(content_columns(config), case["values"])
    ]

    assert told == case["fields"]
    assert "CANARY" not in json.dumps(told)


@pytest.mark.parametrize("stored", ["null", "[]", '{"text": "CANARY-whole"}'])
def test_a_thread_of_another_shape_is_like_no_value(stored: str) -> None:
    assert _one(TALK, as_stored(stored)) == ("text", "")


def test_a_dialogue_does_not_count_for_the_indentation() -> None:
    """A dialogue is no JSON text, however long, so what is beside it stays indented."""
    config = settings_of({"talk": "input", "ref": "evidence"}, thread=THREAD)
    talk = [{"text": "x" * 1_500_000}, {"text": "y" * 1_500_000}]

    fields = _fields(config, {"talk": talk, "ref": {"k": True}})

    assert fields == [
        ("talk", "input", "turns", ""),
        ("ref", "evidence", "json", '{\n  "k": true\n}'),
    ]


@pytest.mark.parametrize(
    ("stored", "text"), [('"想改訂位時間"', "想改訂位時間"), ("1.10", "1.10"), ("true", "true")]
)
def test_a_thread_column_that_is_one_text_is_that_text(stored: str, text: str) -> None:
    """Scenario: 對話串的欄位整欄就是文字."""
    assert _one(TALK, as_stored(stored)) == ("text", text)


def test_without_a_thread_a_list_of_objects_is_shown_as_it_is() -> None:
    stored = '[{"text": "a", "source_note": "b"}]'

    form, text = _one(ONE, as_stored(stored))

    assert (form, json.loads(text)) == ("raw_turns", json.loads(stored))


# The budget: scenario 很大的內容不縮排但完整


PAIR = settings_of({"a": "input", "b": "evidence"})


def _indented(value: object) -> int:
    return len(json.dumps(value, indent=2, ensure_ascii=False).encode())


def _pair_of(size: int) -> tuple[dict[str, str], dict[str, str]]:
    """Return two objects whose indented texts have ``size`` bytes together."""
    first = {"臺": "字" * 300_000}
    second = {"k": ""}
    second["k"] = "x" * (size - _indented(first) - _indented(second))
    assert _indented(first) + _indented(second) == size
    return first, second


def test_two_values_that_just_fit_are_both_indented() -> None:
    assert INDENTED_JSON_MAX_BYTES == 2_097_152
    first, second = _pair_of(INDENTED_JSON_MAX_BYTES)

    texts = [each[3] for each in _fields(PAIR, {"a": first, "b": second})]

    assert texts == [json.dumps(value, indent=2, ensure_ascii=False) for value in (first, second)]


@pytest.mark.parametrize("swapped", [False, True])
def test_one_byte_more_and_neither_is_indented(swapped: bool) -> None:
    first, second = _pair_of(INDENTED_JSON_MAX_BYTES + 1)
    if swapped:
        first, second = second, first

    fields = _fields(PAIR, {"a": first, "b": second})

    assert [each[2] for each in fields] == ["json", "json"]
    assert [each[3] for each in fields] == [
        json.dumps(value, separators=(",", ":"), ensure_ascii=False) for value in (first, second)
    ]


def test_a_text_field_does_not_count() -> None:
    fields = _fields(PAIR, {"a": "x" * 3_000_000, "b": {"k": True}})

    assert fields[1][3] == '{\n  "k": true\n}'


@pytest.mark.parametrize("depth", [100, 5_000, 9_000])
def test_a_deeply_nested_value_is_whole_and_not_indented(depth: int) -> None:
    """Scenario: 層數很多的內容讀得到; the import takes 100 levels, the function any number."""
    inner = "[" + ",".join(["1"] * ((1_000_000 - 2 * depth) // 2)) + "]"
    value: object = as_stored(inner)
    for _ in range(depth - 1):
        value = [value]

    form, text = _one(ONE, value)

    assert form == "json"
    assert text == "[" * (depth - 1) + inner + "]" * (depth - 1)


def test_what_is_no_json_is_a_fault_that_does_not_repeat_it() -> None:
    with pytest.raises(TypeError) as caught:
        _one(ONE, [object])
    assert "object" not in str(caught.value)


def test_no_name_and_no_text_is_in_a_repr() -> None:
    config = settings_of({"CANARY-name": "input"})
    columns = content_columns(config)

    fields: tuple[ItemField, ...] = item_fields(columns, {"CANARY-name": "CANARY-value"})

    assert "CANARY" not in repr(columns) + repr(fields)
