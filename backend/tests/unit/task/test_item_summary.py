"""The label an item is shown by (spec 04-01 §標記員視圖的清單 第 1、31 條, Q45)."""

import json
import uuid
from typing import Any

import pytest

from app.modules.dataset.service import NumberText
from app.modules.task.item_summary import SAMPLE_LABEL_MAX_LENGTH, RunItem, sample_label

ITEM = RunItem(item_id=uuid.UUID(int=1), position=7)


def _stored(text: str) -> Any:
    """Read a JSON value the way ``public_values`` does."""
    return json.loads(text, parse_int=NumberText, parse_float=NumberText)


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
    assert sample_label(ITEM, {"id": _stored(stored)}) == label


def test_two_hundred_code_points_are_kept_and_the_rest_is_cut() -> None:
    """Scenario: 編號的長度."""
    kept = "x" * (SAMPLE_LABEL_MAX_LENGTH - 1) + "\U0001f600"

    assert len(kept) == 200
    assert sample_label(ITEM, {"id": kept}) == kept
    assert sample_label(ITEM, {"id": kept + "y"}) == kept + "…"


def test_an_integer_of_five_thousand_digits_is_cut_like_a_text() -> None:
    assert sample_label(ITEM, {"id": _stored("9" * 5000)}) == "9" * 200 + "…"


def test_half_a_character_does_not_break_the_response() -> None:
    label = sample_label(ITEM, {"id": _stored(r'"a\ud800b"')})

    assert label == "a\ufffdb"
    label.encode("utf-8")


@pytest.mark.parametrize("values", [{}, {"id": None}, {"id": ""}, {"id": ["a"]}, {"id": {"a": 1}}])
def test_an_item_without_the_id_all_should_have_is_a_fault(values: dict[str, object]) -> None:
    """It never falls back to the position: one list has one kind of label."""
    with pytest.raises(LookupError) as caught:
        sample_label(ITEM, values)
    assert "a" not in str(caught.value).split()
