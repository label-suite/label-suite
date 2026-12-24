"""The facts of a whole column, and one value in its shape (change annotation-answering 2.1).

``tests/contracts/prefill_source_cases.json`` is shared with the New Task page, so a rule that
changes on one side fails on the other. Which column prefills what is
``tests/unit/task/test_prefill_source_cases.py``.
"""

import json
from collections.abc import Mapping, Sequence
from itertools import permutations
from pathlib import Path
from typing import Any

import pytest

from app.modules.dataset.column_facts import (
    ColumnFacts,
    ColumnFactsScan,
    merge_facts,
    read_facts,
    stored_facts,
    value_shape,
)
from app.modules.dataset.prefill_values import classify_value

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "prefill_source_cases.json").read_text("utf-8")
)["cases"]
VALUES = [
    value
    for case in CASES
    for file in case["files"]
    for record in file
    for name, value in record.items()
    if name in case["outputs"]
]
PLACE = {"segment": None, "start": 0, "end": 1}
MARK = {**PLACE, "label": "ORG", "text": None, "utterance": None}


def scan(records: Sequence[Mapping[str, object]], public: Sequence[str]) -> Mapping[str, Any]:
    facts = ColumnFactsScan(public)
    for record in records:
        facts.add(list(record), list(record.values()))
    return facts.result()


def as_imported(value: object) -> Any:
    """Return the value with every number a ``float``, as the import decodes it."""
    return json.loads(json.dumps(value), parse_int=float)


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_every_shared_case_has_the_expected_facts(case: dict[str, Any]) -> None:
    """Scenario: 缺值與形狀的規則和瀏覽器相同."""
    expected = {
        name: ColumnFacts(**{"sound": True, "objects": False, **facts})
        for name, facts in case["expected"]["columns"].items()
    }

    for files in (case["files"], as_imported(case["files"])):
        facts = [scan(file, case["outputs"]) for file in files]

        assert merge_facts([each for each in facts if each]) == expected


@pytest.mark.parametrize("value", VALUES, ids=repr)
def test_the_tidied_value_has_the_judged_shape(value: object) -> None:
    shape = value_shape(value)
    tidied = classify_value(value)

    if tidied is None:
        assert shape in (None, "mixed_lists", "other") or not scan([{"y": value}], ["y"])["y"].sound
    else:
        assert tidied.shape == shape


@pytest.mark.parametrize("value", [None, "", " 　", {}])
def test_nothing_has_no_shape(value: object) -> None:
    assert value_shape(value) is None
    assert classify_value(value) is None


def test_a_file_without_records_has_no_facts() -> None:
    assert scan([], ["a"]) == {}
    assert merge_facts([]) == {}


def test_only_the_named_columns_are_looked_at() -> None:
    facts = scan([{"a": "x", "CANARY-column": "CANARY-value"}], ["a"])

    assert list(facts) == ["a"]
    assert "CANARY" not in repr(facts)


def test_a_column_one_record_lacks_is_not_complete_whichever_record_it_is() -> None:
    for records in permutations([{"a": "x", "b": "y"}, {"b": "y"}, {"a": "x", "b": "y"}]):
        facts = scan(records, ["a", "b"])

        assert (facts["a"].complete, facts["b"].complete) == (False, True)


def test_a_column_a_whole_file_lacks_is_not_complete() -> None:
    files = [scan([{"a": "x", "b": "y"}], ["a", "b"]), scan([{"a": "x"}], ["a"])]

    for order in permutations(files):
        merged = merge_facts(order)
        assert (merged["a"].complete, merged["b"].complete) == (True, False)


def test_the_order_of_the_files_does_not_matter() -> None:
    values: list[list[object]] = [["a"], [], [["a", "b"]], ["b", 1]]
    files = [scan([{"y": value}], ["y"]) for value in values]

    assert {merge_facts(order)["y"] for order in permutations(files)} == {
        ColumnFacts("mixed_lists", complete=True, sound=True, objects=False)
    }


ENTITY = {"label": "CANARY-label", "text": "CANARY-text"}


def test_entities_without_a_place_are_noted_and_only_then() -> None:
    """Scenario: 實體的清單有的沒有起訖: the shape is what an older version counted."""
    placed = {"start": 0, "end": 1, "label": "ORG"}
    records: list[dict[str, Any]] = [
        {"a": [placed], "b": [placed], "c": [{**ENTITY, "start": 3}]}
    ] * 2
    records[1] = {**records[1], "b": [placed, ENTITY]}

    stored = stored_facts(scan(records, ["a", "b", "c"]))

    other = {"shape": "other", "complete": True, "sound": True, "objects": True}
    assert stored == {
        "a": {**other, "shape": "spans"},
        "b": {**other, "unplaced": True},
        "c": other,
    }
    assert read_facts(json.loads(json.dumps(stored)))["b"].unplaced
    assert "CANARY" not in json.dumps(stored)


def test_facts_of_another_version_are_read_without_the_note() -> None:
    """Scenario: 以前記下的紀錄照樣讀得到: one that lacks it, and one with a key nobody knows."""
    old = {"shape": "other", "complete": True, "sound": True, "objects": True}

    facts = read_facts({"a": old, "b": {**old, "of_tomorrow": 1}})

    assert [each.unplaced for each in facts.values()] == [False, False]


def test_a_value_with_an_entity_without_a_place_is_only_read_when_that_is_expected() -> None:
    spans = [
        {"start": 0, "end": 1, "label": "ORG", "utterance": "u1", "CANARY": 1},
        {"label": "LOC", "text": "x", "utterance": True},
        {"label": "LOC", "text": "y", "start": None, "utterance": ["CANARY"]},
    ]

    tidied = classify_value(spans, unplaced=True)

    assert classify_value(spans) is None
    assert classify_value([*spans, "CANARY"], unplaced=True) is None
    assert tidied is not None
    assert tidied.shape == "spans"
    nowhere = {"segment": None, "start": None, "end": None}
    assert tidied.value == [
        {**PLACE, "label": "ORG", "text": None, "utterance": "u1"},
        {**nowhere, "label": "LOC", "text": "x", "utterance": "true"},
        {**nowhere, "label": "LOC", "text": "y", "utterance": None},
    ]


def test_stored_facts_come_back_and_hold_four_things_per_column() -> None:
    facts = scan([{"y": [{"start": 0, "end": 1, "label": "CANARY-label"}]}], ["y"])
    stored = stored_facts(facts)

    assert stored == {"y": {"shape": "spans", "complete": True, "sound": True, "objects": True}}
    assert read_facts(json.loads(json.dumps(stored))) == facts


@pytest.mark.parametrize(
    "stored",
    [
        None,
        ["CANARY-column"],
        {"CANARY-column": None},
        {"CANARY-column": {"shape": "label"}},
        {"CANARY-column": {"shape": "odd", "complete": True, "sound": True, "objects": True}},
        {"CANARY-column": {"shape": "label", "complete": 1, "sound": True, "objects": True}},
    ],
)
def test_facts_that_cannot_be_read_are_refused_without_a_name(stored: object) -> None:
    with pytest.raises(RuntimeError) as error:
        read_facts(stored)

    assert "CANARY" not in str(error.value)


@pytest.mark.parametrize(
    ("written", "segment"),
    [
        (None, None),
        (0, 0),
        (1.0, 1),
        ("0", -1),
        (0.5, -1),
        (True, -1),
        (-3, -1),
        (1e300, -1),
        ([], -1),
    ],
)
def test_a_segment_is_an_index_or_one_that_does_not_exist(written: object, segment: object) -> None:
    span = {"start": 0, "end": 1, "label": "ORG", "segment": written}

    tidied = classify_value([span])

    assert tidied is not None
    assert tidied.value == [{**MARK, "segment": segment}]


def test_positions_and_numbers_stay_as_written() -> None:
    spans = classify_value([{"start": 5, "end": -2.5, "label": ""}])
    number = classify_value(3.4)

    assert spans is not None and number is not None
    assert spans.value == [{**MARK, "start": 5, "end": -2.5, "label": ""}]
    assert number.value == 3.4


def test_fields_a_shape_does_not_have_are_left_out() -> None:
    end = {"text": "a", "start": 0, "end": 1, "CANARY-key": "CANARY-value"}
    triple = {"e1": end, "rel": {"text": "r", "note": "CANARY"}, "e2": "b", "note": "CANARY"}
    span = {"start": 0, "end": 1, "label": "ORG", "note": "CANARY"}

    triples, spans = classify_value([triple]), classify_value([span])

    assert triples is not None and spans is not None
    assert triples.value == [
        {
            "first": {"text": "a", "position": PLACE, "utterance": None},
            "relation": {"text": "r", "position": None, "utterance": None},
            "second": {"text": "b", "position": None, "utterance": None},
            "relation_type": None,
        }
    ]
    assert spans.value == [MARK]
    assert "CANARY" not in repr(triples)


@pytest.mark.parametrize(("written", "kind"), [("treats", "treats"), (" ", None), (3, None)])
def test_a_relation_type_is_a_text_with_something_in_it(written: object, kind: object) -> None:
    triples = classify_value([{"subj": "a", "rel": "r", "obj": "b", "relation_type": written}])

    assert triples is not None
    assert triples.value[0]["relation_type"] == kind


def test_every_text_goes_through_the_given_function() -> None:
    end = {"text": "x", "start": 0, "end": 1}
    values: list[Any] = [
        "x",
        ["x"],
        [["x"]],
        {"x": 1},
        [{"start": 0, "end": 1, "label": "x"}],
        [{"e1": end, "rel": "x", "e2": "x", "relation_type": "x"}],
    ]

    for value in values:
        tidied = classify_value(value, lambda text: text.replace("x", "seen"))

        assert tidied is not None
        written = json.dumps(tidied.value)
        assert "seen" in written
        assert '"x"' not in written


def test_an_empty_list_is_the_same_whatever_the_column_holds() -> None:
    tidied = classify_value([])

    assert tidied is not None
    assert (tidied.shape, tidied.value) == ("empty", [])


def test_a_value_is_not_part_of_a_repr() -> None:
    assert "CANARY" not in repr(classify_value("CANARY-text"))
