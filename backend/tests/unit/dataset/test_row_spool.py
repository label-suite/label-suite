"""The unnamed file that holds the split records between reading and writing them.

system-design §記憶體與暫存: it holds answers, so it must never have a name, must give every
character back as it was, and must be closed whatever happens.
"""

import tempfile
from pathlib import Path

import pytest

from app.modules.dataset.classification import ItemParts
from app.modules.dataset.row_spool import RowSpool

Fields = tuple[int, str, str | None, str | None, str | None, bool]

ROWS: list[Fields] = [
    (1, '{"a":"\\u0000","b":"\\ud800"}', "test", '{"label":1.10}', '{"n":1E5}', False),
    (3, '{"中文":"😀 "}', None, None, None, False),
    (4, "{}", "train", '{"label":""}', "{}", False),
    (200_000, '{"a":' + '"' + "字" * 300_000 + '"}', "test", None, None, True),
]


def _parts(fields: Fields) -> ItemParts:
    row_no, public, split, answer, other, missing = fields
    return ItemParts(row_no, public, split, answer, other, missing)  # type: ignore[arg-type]


def _fields(parts: ItemParts) -> Fields:
    return (
        parts.row_no,
        parts.public,
        parts.split,
        parts.answer,
        parts.other,
        parts.missing_answer,
    )


def test_rows_come_back_exactly_as_they_went_in() -> None:
    with RowSpool() as spool:
        for row in ROWS:
            spool.add(_parts(row))

        for _ in range(2):
            batches = list(spool.batches(max_rows=100, max_bytes=10_000_000))
            assert [[_fields(parts) for parts in batch] for batch in batches] == [ROWS]


def test_a_batch_ends_at_either_limit_and_always_holds_a_row() -> None:
    with RowSpool() as spool:
        for row in ROWS:
            spool.add(_parts(row))

        def shape(max_rows: int, max_bytes: int) -> list[int]:
            return [len(batch) for batch in spool.batches(max_rows, max_bytes)]

        assert shape(3, 10_000_000) == [3, 1]
        assert shape(100, 1_000) == [3, 1]
        assert shape(100, 1) == [1, 1, 1, 1]


def test_an_empty_spool_has_no_batch() -> None:
    with RowSpool() as spool:
        assert list(spool.batches(10, 10)) == []


def test_the_file_has_no_name(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))

    with RowSpool() as spool:
        spool.add(_parts((1, '{"a":"CANARY"}', None, None, None, False)))
        list(spool.batches(1, 1))
        assert list(tmp_path.rglob("*")) == []
        assert "CANARY" not in repr(spool)


def test_the_file_is_closed_when_the_work_fails() -> None:
    spool = RowSpool()

    with pytest.raises(RuntimeError, match="boom"), spool:
        spool.add(_parts(ROWS[0]))
        raise RuntimeError("boom")

    assert spool.closed
    spool.close()
