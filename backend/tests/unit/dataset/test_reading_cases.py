"""The platform reads every shared case the way the browser does (dataset-import design D10).

``tests/contracts/dataset_reading_cases.json`` is the one list; the frontend runs it in
``reading-cases.test.ts``. A new case needs no change here. Every case also runs with a
window of a few characters, so that text, escapes, numbers and lines are cut in every place.
"""

import base64
import io
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from app.modules.dataset.reading_rules import is_missing, record_path
from app.modules.dataset.record_reader import (
    DatasetFileError,
    ReadLimits,
    RecordProblem,
    SourceRecord,
    iter_records,
)

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "dataset_reading_cases.json").read_text("utf-8")
)["cases"]


def _content(case: dict[str, Any]) -> bytes:
    if "base64" in case:
        return base64.b64decode(case["base64"])
    text: str = case["text"]
    return text.encode("utf-8")


def read(case: dict[str, Any], window: int) -> dict[str, Any]:
    """Return what the platform reads, in the shape of a case's ``expected``."""
    columns: dict[str, None] = {}
    present: dict[str, int] = {}
    rows: list[int] = []
    limits = ReadLimits(window=window)
    try:
        for record in iter_records(io.BytesIO(_content(case)), case["rowSource"], limits, columns):
            if isinstance(record, RecordProblem):
                return {"error": {"code": record.code, "row": record.row_no}}
            rows.append(record.row_no)
            for name, value in zip(record.names, record.values, strict=True):
                present[name] = present.get(name, 0) + (not is_missing(value))
    except DatasetFileError as error:
        return {"error": {"code": error.code, "row": error.row_no}}
    return {
        "count": len(rows),
        "rows": rows,
        "columns": sorted(columns),
        "missing": {name: len(rows) - present[name] for name in columns},
    }


def _expected(case: dict[str, Any]) -> dict[str, Any]:
    expected: dict[str, Any] = case["expected"]
    if "columns" in expected:
        return {**expected, "columns": sorted(expected["columns"])}
    return expected


@pytest.mark.parametrize("window", [1, 7, 65_536])
@pytest.mark.parametrize("case", CASES, ids=lambda case: str(case["name"]))
def test_the_platform_reads_the_shared_cases(case: dict[str, Any], window: int) -> None:
    """Scenario: 共用的案例兩邊結果相同; Scenario: 只有平台會擋的案例."""
    assert read(case, window) == _expected(case)


def test_the_list_covers_what_the_two_sides_may_differ_in() -> None:
    """Scenario: 新的案例只加一處."""
    names = [case["name"] for case in CASES]
    assert len(names) == len(set(names))
    assert {case.get("browser", "same") for case in CASES} == {"same", "reads", "refused"}
    for case in CASES:
        assert ("text" in case) != ("base64" in case)
        assert "error" in case["expected"] or case.get("browser") != "reads"


def _paths() -> Iterator[tuple[list[str | int], str]]:
    yield [], "$"
    yield ["data", "a/b"], "/data/a~1b"
    yield ["m~n", 0, ""], "/m~0n/0/"


@pytest.mark.parametrize(("source", "expected"), list(_paths()))
def test_the_record_path_is_an_rfc_6901_pointer(source: list[str | int], expected: str) -> None:
    """[05-03-S66] The path of a nested source is written the RFC 6901 way."""
    assert record_path(source) == expected


def test_reading_stops_at_the_first_broken_line() -> None:
    """Scenario: 一行一筆的某一行壞掉."""
    lines = [b'{"a": %d}' % number for number in range(1, 13)]
    lines[2] = b"CANARY-LINE-3"
    lines[8] = b"CANARY-LINE-9"
    rows: list[int] = []

    with pytest.raises(DatasetFileError) as caught:
        for record in iter_records(io.BytesIO(b"\n".join(lines)), []):
            rows.append(record.row_no)

    assert rows == [1, 2]
    assert (caught.value.code, caught.value.row_no) == ("invalid_json", 3)
    assert "CANARY" not in repr(caught.value) + str(caught.value)


@pytest.mark.parametrize("window", [1, 40, 65_536])
def test_flat_and_nested_records_give_the_same_parts(window: int) -> None:
    """The quick way of reading a flat record must cut out exactly what the thorough one does."""
    flat = '{ "a" : "x,\\"b\\":1" ,"b":-1.50E+3,\t"\\u0063\\"" :null,"d":"" , "e":true}'
    nested = flat[:-1] + ',"z":[]}'
    bracket = flat[:-1] + ',"z":"[{"}'
    content = f"[{flat},{flat},{nested},{nested},{flat},{bracket},{flat},{{}},{flat}]".encode()

    records = list(iter_records(io.BytesIO(content), [], ReadLimits(window=window)))

    members = ['"a" : "x,\\"b\\":1"', '"b":-1.50E+3', '"\\u0063\\"" :null', '"d":""', '"e":true']
    last = {3: ['"z":[]'], 4: ['"z":[]'], 6: ['"z":"[{"']}
    assert len(records) == 9
    for record in records:
        assert isinstance(record, SourceRecord)
        expected = [] if record.row_no == 8 else [*members, *last.get(record.row_no, [])]
        assert record.members == expected
        assert len(record.names) == len(record.values) == len(expected)
    assert records[0].names == ["a", "b", 'c"', "d", "e"]  # type: ignore[union-attr]
    assert records[0].values == ['x,"b":1', -1500.0, None, "", True]  # type: ignore[union-attr]
