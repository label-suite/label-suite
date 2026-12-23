"""What the platform says of a public column is what the browser said of the same file.

Spec dataset-editing-preview "型別與缺值看全部紀錄"; #1200 system-design §編輯時讀得到什麼. The
expected ``profile`` of each shared case was taken from the browser's own functions; the frontend
compares it in ``reading-cases.test.ts``.
"""

import io
import json
from typing import Any

import pytest

from app.modules.dataset.column_profiles import (
    FIELD_NAME_MAX_UNITS,
    MISSING_RECORDS_MAX,
    THREAD_FIELDS_MAX,
    ColumnProfile,
    ColumnProfiler,
    MissingRecord,
    thread_shape,
)
from app.modules.dataset.record_reader import RecordProblem, SourceRecord, iter_records
from tests.unit.dataset.test_reading_cases import CASES, _content

PROFILED = [case for case in CASES if "profile" in case]


def _records(content: bytes, source: list[Any], columns: dict[str, None]) -> list[SourceRecord]:
    found = []
    for record in iter_records(io.BytesIO(content), source, columns=columns):
        assert not isinstance(record, RecordProblem)
        found.append(record)
    return found


def _profiles(records: list[SourceRecord], columns: list[str]) -> dict[str, ColumnProfile]:
    profiler = ColumnProfiler(columns)
    for record in records:
        profiler.add(1, record.row_no, record.names, record.values, record.members)
    return {profile.name: profile for profile in profiler.profiles()}


def _shape(record: SourceRecord) -> dict[str, Any]:
    names = {
        "is_text": "isText",
        "is_turn_id": "isTurnId",
        "is_scalar": "isScalar",
        "is_filled": "isFilled",
    }
    return {
        column.name: None
        if column.fields is None
        else {
            field.name: [alias for name, alias in names.items() if getattr(field, name)]
            for field in column.fields
        }
        for column in thread_shape(record.names, record.values)
    }


def test_every_file_the_platform_reads_has_a_profile() -> None:
    assert [c["name"] for c in CASES if ("error" in c["expected"]) == ("profile" in c)] == []
    assert {"subfieldNamedLikeABuiltIn", "subfieldsOfEveryKind"} <= {c["name"] for c in PROFILED}


@pytest.mark.parametrize("case", PROFILED, ids=lambda case: str(case["name"]))
def test_the_platform_and_the_browser_say_the_same(case: dict[str, Any]) -> None:
    """Scenarios: 和瀏覽器算的相同; 平台與瀏覽器算的相同."""
    columns: dict[str, None] = {}
    records = _records(_content(case), case["rowSource"], columns)

    profiles = _profiles(records, list(columns))

    assert {name: list(profile.types) for name, profile in profiles.items()} == (
        case["profile"]["types"]
    )
    missing = {name: profile.missing_count for name, profile in profiles.items()}
    assert missing == case["expected"]["missing"]
    empty = {name: p.empty_list_count for name, p in profiles.items() if p.empty_list_count}
    assert empty == case["profile"].get("emptyLists", {})
    assert all(p.present_count + p.missing_count == len(records) for p in profiles.values())
    assert [_shape(record) for record in records[:20]] == case["profile"]["shapes"]


def test_only_an_empty_list_is_counted_as_one() -> None:
    """Scenario: 只有空清單才算."""
    values = ["[]", "[ ]", "[[]]", "{}", '""', "0", "[null]"]
    content = "[" + ",".join(f'{{"v":{value}}}' for value in values) + "]"

    profile = _profiles(_records(content.encode(), [], {}), ["v"])["v"]

    assert (profile.present_count, profile.missing_count, profile.empty_list_count) == (3, 4, 2)
    assert profile.types == ("number", "array")
    assert [(r.row_no, r.is_empty_list) for r in profile.missing_records] == [
        (1, True),
        (2, True),
        (4, False),
    ]


def test_the_empty_lists_past_the_named_records_are_counted() -> None:
    records = _records(b'[{"v":null},{},{"v":""},{"v":[]},{"v":[]}]', [], {})

    profile = _profiles(records, ["v"])["v"]

    assert (profile.missing_count, profile.empty_list_count) == (5, 2)
    assert [r.is_empty_list for r in profile.missing_records] == [False, False, False]


def test_the_first_missing_records_are_named() -> None:
    rows = [
        {"id": "c-1", "v": 1},
        {"id": "x" * 201, "v": ""},
        {"id": 7},
        {"id": True, "v": None},
        {"id": "c-5", "v": []},
    ]
    records = _records(json.dumps(rows).encode(), [], {})

    profile = _profiles(records, ["v", "id"])["v"]

    assert profile.types == ("number",)
    assert (profile.present_count, profile.missing_count) == (1, 4)
    assert profile.missing_records == (
        MissingRecord(1, 2, "x" * 200, is_empty_list=False),
        MissingRecord(1, 3, "7", is_empty_list=False),
        MissingRecord(1, 4, None, is_empty_list=False),
    )
    assert len(profile.missing_records) == MISSING_RECORDS_MAX


@pytest.mark.parametrize(
    ("written", "told"),
    [
        ("12345678901234567890", "12345678901234567890"),
        ("1.10", "1.10"),
        ('"\\u4f60"', "你"),
        ('" "', None),
        ("null", None),
        ("[1]", None),
        ('"\\ud800"', None),
    ],
)
def test_an_id_is_told_as_the_file_wrote_it(written: str, told: str | None) -> None:
    [record] = _records(f'[{{"id" : {written} ,"v":null}}]'.encode(), [], {})

    [missing] = _profiles([record], ["id", "v"])["v"].missing_records

    assert missing.record_id == told


def test_an_id_that_is_not_public_is_never_told() -> None:
    """Scenario: 受保護的 id 不當缺值的指路."""
    records = _records(b'[{"id":"CANARY","v":null}]', [], {})

    profiles = _profiles(records, ["v"])

    assert list(profiles) == ["v"]
    assert profiles["v"].missing_records == (MissingRecord(1, 1, None, is_empty_list=False),)


def test_a_shape_describes_so_many_fields_with_names_so_long() -> None:
    # Two units for each character outside the basic plane, as in the browser.
    long = {"k" * FIELD_NAME_MAX_UNITS: 1, "\U0001f600" * 101: 1, "\U0001f600" * 100: 1}
    many = {f"f{n}": n for n in range(THREAD_FIELDS_MAX + 5)}

    [first, second] = thread_shape(["long", "many"], [[long], [many]])

    assert first.fields is not None and second.fields is not None
    assert [field.name for field in first.fields] == ["k" * 200, "\U0001f600" * 100]
    assert len(second.fields) == THREAD_FIELDS_MAX


def test_nothing_of_the_content_is_printed() -> None:
    [record] = _records(b'[{"id":"CANARY","CANARY":[{"CANARY":"CANARY"}],"v":null}]', [], {})

    profiles = list(_profiles([record], ["id", "CANARY", "v"]).values())
    shape = thread_shape(record.names, record.values)

    assert profiles[2].missing_records[0].record_id == "CANARY"
    assert shape[1].fields is not None
    assert "CANARY" not in repr(profiles) + repr(shape)
