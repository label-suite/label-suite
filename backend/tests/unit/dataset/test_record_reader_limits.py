"""The limits of reading a source file, its memory, and what its errors carry.

Spec ``dataset-ingestion`` "資料集的上限在平台端再擋一次" and "讀不了的檔案或紀錄整次拒絕", the
reading half: exactly at a limit passes, one more is refused by its own code. The bytes are
built here and hold ``CANARY`` wherever a leak could start.
"""

import io
import json
import tempfile
import tracemalloc
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.modules.dataset.reading_rules import (
    MAX_COLUMN_NAME_LENGTH,
    MAX_COLUMNS,
    MAX_NESTING,
    MAX_RECORD_BYTES,
)
from app.modules.dataset.record_reader import (
    DatasetFileError,
    ReadLimits,
    RecordBudget,
    RecordProblem,
    SourceRecord,
    iter_records,
)

CHARACTERS = {"ascii": "x", "three-byte": "字", "four-byte": "😀"}


class _Counting(io.BytesIO):
    """A file that counts the bytes read from it."""

    taken = 0

    def read(self, size: int | None = -1, /) -> bytes:
        piece = super().read(size)
        self.taken += len(piece)
        return piece


def _read(content: bytes, limits: ReadLimits | None = None) -> list[SourceRecord | RecordProblem]:
    return list(iter_records(io.BytesIO(content), [], limits))


def _record_of(size: int, character: str) -> bytes:
    """Return one record that takes exactly ``size`` bytes."""
    room = size - len(b'{"a":""}')
    count, rest = divmod(room, len(character.encode()))
    return b'{"a":"' + character.encode() * count + b"x" * rest + b'"}'


def _array(*records: bytes) -> bytes:
    return b"[" + b",".join(records) + b"]"


@pytest.mark.parametrize("by_line", [False, True], ids=["array", "lines"])
@pytest.mark.parametrize("character", CHARACTERS.values(), ids=list(CHARACTERS))
def test_a_record_may_take_one_megabyte_and_no_byte_more(character: str, by_line: bool) -> None:
    fits = _record_of(MAX_RECORD_BYTES, character)
    over = _record_of(MAX_RECORD_BYTES + 1, character)
    records = [b'{"a":1}', fits, over, b'{"a":2}']
    assert (len(fits), len(over)) == (1_048_576, 1_048_577)

    found = _read(b"\n".join(records) if by_line else _array(*records))

    assert [item.row_no for item in found] == [1, 2, 3, 4]
    assert found[2] == RecordProblem(3, "record_too_large")
    assert sum(isinstance(item, SourceRecord) for item in found) == 3


def test_a_record_far_too_large_is_refused_and_reading_goes_on() -> None:
    huge = b'{"a":[' + b'{"CANARY":"\\u0041"},' * 200_000 + b"1]}"

    found = _read(_array(huge, b'{"a":1}'))

    assert found[0] == RecordProblem(1, "record_too_large")
    assert isinstance(found[1], SourceRecord) and found[1].row_no == 2


def test_an_item_that_is_no_object_may_be_of_any_size() -> None:
    big = b"[" + b"[1," * 5_000 + b"2" + b"]" * 5_000 + b',"' + b"x" * 3_000_000 + b'"]'

    [record] = _read(_array(big, b'{"a":1}'))

    assert record.row_no == 2


def test_a_file_may_have_one_thousand_columns() -> None:
    names = [f"c{number}" for number in range(MAX_COLUMNS)]
    half = MAX_COLUMNS // 2
    first = json.dumps(dict.fromkeys(names[:half], 1)).encode()
    second = json.dumps(dict.fromkeys(names[half:], 1)).encode()
    columns: dict[str, None] = {}

    list(iter_records(io.BytesIO(_array(first, second)), [], None, columns))
    assert list(columns) == names

    with pytest.raises(DatasetFileError) as caught:
        _read(_array(first, second, b'{"CANARY":1}'))
    assert (caught.value.code, caught.value.row_no) == ("too_many_columns", None)


def test_a_column_name_may_have_one_thousand_characters() -> None:
    name = "欄" * (MAX_COLUMN_NAME_LENGTH - 1) + "😀"
    assert len(_read(_array(json.dumps({name: 1}).encode()))) == 1

    with pytest.raises(DatasetFileError) as caught:
        _read(_array(json.dumps({name + "x": 1}).encode()))
    assert (caught.value.code, caught.value.row_no) == ("column_name_too_long", None)


@pytest.mark.parametrize("pair", ["[]", "{}"])
def test_a_record_may_nest_one_hundred_levels(pair: str) -> None:
    opening = '{"b":' if pair == "{}" else "["

    def nested(levels: int) -> bytes:
        inner = levels - 1
        return f'{{"a":{opening * (inner - 1)}{pair}{pair[1] * (inner - 1)}}}'.encode()

    found = _read(_array(nested(MAX_NESTING), nested(MAX_NESTING + 1)))

    assert isinstance(found[0], SourceRecord)
    assert found[1] == RecordProblem(2, "too_deep")


def test_brackets_inside_text_are_not_levels() -> None:
    [record] = _read(_array(b'{"a":"' + b'[{\\"' * 500 + b'"}'))

    assert isinstance(record, SourceRecord)


@pytest.mark.parametrize("levels", [5_000, 300_000])
def test_a_record_past_every_recursion_limit_is_too_deep(levels: int) -> None:
    deep = b'{"a":' + b"[" * levels + b"]" * levels + b"}"

    assert _read(_array(deep, b'{"a":1}'))[0] == RecordProblem(1, "too_deep")


def test_all_files_share_one_budget_that_counts_only_objects() -> None:
    limits = ReadLimits(RecordBudget(5))
    first = io.BytesIO(_array(b'{"a":1}', b"1", b"null", b'{"a":2}', b"[]", b'{"a":3}'))
    second = io.BytesIO(_array(*[b'{"a":1}'] * 10))

    assert len(list(iter_records(first, [], limits))) == 3
    kept = []
    with pytest.raises(DatasetFileError) as caught:
        for record in iter_records(second, [], limits):
            kept.append(record.row_no)

    assert kept == [1, 2]
    assert (caught.value.code, caught.value.row_no) == ("too_many_records", None)


def test_reading_stops_when_the_budget_is_used_up() -> None:
    lines = _Counting(b'{"a":1}\n' * 500_000)

    with pytest.raises(DatasetFileError):
        list(iter_records(lines, [], ReadLimits(RecordBudget(10), window=1_000)))

    assert lines.taken < 10_000


def _peak(content: bytes) -> int:
    """Return the most memory in use while reading, the file itself left out."""
    stream = io.BytesIO(content)
    tracemalloc.start()
    try:
        for _ in iter_records(stream, []):
            pass
        return tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


@pytest.mark.parametrize("by_line", [False, True], ids=["array", "lines"])
def test_memory_does_not_grow_with_the_file(by_line: bool) -> None:
    record = _record_of(2_000, "字")

    def content(megabytes: int) -> bytes:
        records = [record] * (megabytes * 1024 * 1024 // len(record))
        return b"\n".join(records) if by_line else _array(*records)

    small, large = _peak(content(5)), _peak(content(50))

    assert large - small <= 10 * 1024 * 1024
    assert large <= 20 * 1024 * 1024


def _around(*members: str) -> bytes:
    """Return an object with ``members`` around a list of one record."""
    return ("{" + ",".join([*members, '"data":[{"text":"b"}]']) + "}").encode()


def _read_inside(content: bytes, window: int = 4_096) -> list[SourceRecord | RecordProblem]:
    return list(iter_records(io.BytesIO(content), ["data"], ReadLimits(window=window)))


def _vocabulary(*more: str, words: int = 200_000) -> str:
    """Return an object whose names alone take more than one record may."""
    names = [f'"字{number:07}":{number}' for number in range(words)]
    assert sum(len(name.encode()) for name in names) > 2 * MAX_RECORD_BYTES
    return "{" + ",".join([*names, *more]) + "}"


@pytest.fixture
def waiting(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Give the process a temporary directory of its own."""
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    return tmp_path


@pytest.mark.parametrize("place", ["beside", "around"])
def test_metadata_may_have_any_number_of_names(place: str, waiting: Path) -> None:
    vocabulary = _vocabulary()
    content = (
        _around(f'"vocabulary":{vocabulary}') if place == "beside" else _around(vocabulary[1:-1])
    )

    [record] = _read_inside(content)

    assert isinstance(record, SourceRecord) and record.names == ["text"]
    assert list(waiting.iterdir()) == []


@pytest.mark.parametrize(
    "repeated",
    [
        f'"vocabulary":{_vocabulary('"字0000007":1')}',
        f'"vocabulary":{_vocabulary('"\\u5b570000007":1')}',
        f'"vocabulary":{_vocabulary('"字0199999":1')}',
        f'"outer":1,"vocabulary":{_vocabulary()},"outer":2',
        f'"a":{{"b":{{"inner":1,"c":{_vocabulary()},"inner":2}}}}',
        f'"a":[{_vocabulary()},{_vocabulary()},{{"x":{_vocabulary()},"x":1}}]',
    ],
    ids=["first", "escaped", "last", "outer", "between", "third"],
)
def test_a_name_repeated_across_a_large_object_is_found(repeated: str, waiting: Path) -> None:
    with pytest.raises(DatasetFileError) as caught:
        _read_inside(_around(repeated))

    assert (caught.value.code, caught.value.row_no) == ("duplicate_field", None)
    assert list(_chain(caught.value)) == [caught.value]
    assert list(waiting.iterdir()) == []


def test_two_objects_may_have_the_same_many_names(waiting: Path) -> None:
    vocabulary = _vocabulary()
    nested = _vocabulary(f'"字":{vocabulary}')

    assert (
        len(_read_inside(_around(f'"a":{vocabulary}', f'"b":{vocabulary}', f'"c":{nested}'))) == 1
    )


@pytest.mark.parametrize("window", [4_096, 8 * 1024 * 1024])
@pytest.mark.parametrize("character", CHARACTERS.values(), ids=list(CHARACTERS))
@pytest.mark.parametrize("depth", [0, 1])
def test_one_name_outside_the_records_may_be_as_long_as_a_record(
    window: int, character: str, depth: int
) -> None:
    def content(size: int) -> bytes:
        count, rest = divmod(size, len(character.encode()))
        member = f'"{character * count}{"x" * rest}":1'
        return _around(f'"m":{{{member}}}' if depth else member)

    assert len(_read_inside(content(MAX_RECORD_BYTES), window)) == 1
    with pytest.raises(DatasetFileError) as caught:
        _read_inside(content(MAX_RECORD_BYTES + 1), window)
    assert (caught.value.code, caught.value.row_no) == ("column_name_too_long", None)


def test_the_names_on_disk_are_gone_when_reading_ends_early(waiting: Path) -> None:
    records = iter_records(io.BytesIO(_around(f'"vocabulary":{_vocabulary()}')), ["data"])
    next(records)

    assert list(waiting.iterdir()) == [], "the file has no name even while it is in use"
    records.close()
    with pytest.raises(StopIteration):
        next(records)


def test_closed_objects_do_not_count_against_the_open_ones() -> None:
    inner = ",".join(f'"{number:07}":1' for number in range(5_000))
    members = [f'"m{number}":{{{inner}}}' for number in range(100)]

    assert len(_read_inside(_around(*members))) == 1


@pytest.mark.parametrize("name", ["x" * 3_000, "\\u0061" * 3_000], ids=["plain", "escaped"])
def test_a_repeated_name_longer_than_the_window_is_found(name: str) -> None:
    with pytest.raises(DatasetFileError) as caught:
        _read_inside(_around(f'"{name}":1', f'"{name}":2'), window=100)

    assert (caught.value.code, caught.value.row_no) == ("duplicate_field", None)


@pytest.mark.parametrize("shape", ["many objects", "one object"])
def test_memory_does_not_grow_with_what_is_outside_the_records(shape: str) -> None:
    def content(megabytes: int) -> bytes:
        if shape == "one object":
            words = megabytes * 1024 * 1024 // 12
            return _around(*(f'"{number:07}":1' for number in range(words)))
        objects = (megabytes * 1024 * 1024) // 60_000
        inner = ",".join(f'"{number:07}":1' for number in range(5_000))
        return _around(*(f'"m{number}":{{{inner}}}' for number in range(objects)))

    def peak(data: bytes) -> int:
        stream = io.BytesIO(data)
        tracemalloc.start()
        try:
            for _ in iter_records(stream, ["data"]):
                pass
            return tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()

    small, large = peak(content(4)), peak(content(16))

    assert large - small <= 2 * 1024 * 1024
    assert large <= 20 * 1024 * 1024


def _chain(error: BaseException | None) -> Iterator[BaseException]:
    while error is not None:
        yield error
        error = error.__cause__ or error.__context__


@pytest.mark.parametrize(
    "content",
    [
        b'[{"CANARY":"CANARY \xff"}]',
        b'[{"CANARY":"\xe5',
        b'[{"CANARY":CANARY}]',
        b'[{"CANARY":"CANARY"',
        b'{"CANARY":"CANARY"}\n{"CANARY":"CANARY\n',
        b'"CANARY"',
        b'[[{"CANARY":1,"CANARY":2}]]',
        json.dumps([{"CANARY" * 200: 1}]).encode(),
    ],
    ids=[
        "bytes",
        "cut-character",
        "broken-value",
        "cut-record",
        "broken-line",
        "no-list",
        "repeated-outside",
        "long-name",
    ],
)
def test_no_error_carries_what_was_read(content: bytes) -> None:
    with pytest.raises(DatasetFileError) as caught:
        _read(content)

    errors = list(_chain(caught.value))
    assert errors == [caught.value], "the error must stand alone"
    assert "CANARY" not in repr(errors) + str(caught.value) + repr(vars(caught.value))


def test_records_and_problems_print_no_content() -> None:
    record, problem = _read(b'[{"CANARY":"CANARY"},{"CANARY":1,"CANARY":"CANARY"}]')

    assert repr(record) == "SourceRecord(row_no=1)" == str(record)
    assert "CANARY" not in repr(problem)


def test_a_record_keeps_the_text_of_the_file() -> None:
    content = '[{ "a" : 1.10 , "b":1E5,"\\u0063":"\\ud800\\u0000中" ,"d":[ 1, -0 ]}]'

    [record] = _read(content.encode())

    assert isinstance(record, SourceRecord)
    assert record.members == [
        '"a" : 1.10',
        '"b":1E5',
        '"\\u0063":"\\ud800\\u0000中"',
        '"d":[ 1, -0 ]',
    ]
    assert record.names == ["a", "b", "c", "d"]
    assert record.values[2] == "\ud800\u0000中"
