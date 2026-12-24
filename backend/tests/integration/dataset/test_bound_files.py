"""Checking the files a changed dataset keeps, and new files against them (#1200).

Spec task-dataset-replacement "上限把保留的檔案算進去", "拿錯誤問不出哪一欄受保護" and
"對話串的子欄位看換檔之後的全部檔案"; system-design §檢查已匯入的檔案. The kept files are imported
for real; the large counts are put into ``KeptFiles``, which is only a value.
"""

import dataclasses
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.classification import ColumnNeeds, NamedColumn, NestedFields
from app.modules.dataset.errors import DatasetImportRefusedError
from app.modules.dataset.import_plan import KeptFiles
from app.modules.dataset.service import KeptScan, check_kept, kept_files, usable_columns
from app.modules.dataset.service.importing import WRITE_BATCH_ROWS
from tests.factories.datasets import (
    SourceFile,
    canary_file,
    import_dataset,
    import_service,
    source_file,
    upload,
)
from tests.support.dataset_drafts import draft_file
from tests.support.leak_scan import forbidden_statement, sent_statements

pytestmark = pytest.mark.integration

ROLE: tuple[str | int, ...] = ("fieldRoles", 0)
MB = 1024 * 1024
type Found = list[tuple[tuple[str | int, ...], str]]


async def _version(
    db: AsyncSession, root: Path, user_id: uuid.UUID, files: Sequence[SourceFile]
) -> uuid.UUID:
    imported, _ = await import_dataset(db, root, user_id, files)
    return imported.version_id


def _needs(*names: str) -> ColumnNeeds:
    return ColumnNeeds(existing=tuple(NamedColumn(ROLE, name) for name in names))


def _thread(*names: str) -> ColumnNeeds:
    fields = tuple(NamedColumn(("threadFields", name), name) for name in names)
    return ColumnNeeds(nested=NestedFields("turns", fields))


def _turns(rows: int, *names: str, extra: dict[str, Any] | None = None) -> SourceFile:
    turn = dict.fromkeys(names, "words")
    return source_file([{"turns": [turn], **(extra or {})}] * rows, public=["turns"])


async def _new(root: Path, files: Sequence[SourceFile], kept: KeptFiles, **plan: Any) -> Found:
    """Check and read new files next to ``kept`` ones and return the problems."""
    service, sent = import_service(root), upload(files)
    whole = dataclasses.replace(sent.plan, kept=kept, **plan)
    found = service.check(sent.files, sent.evidence, whole)
    if not found:
        try:
            with await service.prepare(sent.files, whole):
                return []
        except DatasetImportRefusedError as error:
            found = list(error.problems)
    return [(problem.path, problem.code) for problem in found]


async def _kept_problems(
    db: AsyncSession, kept: KeptFiles, needs: ColumnNeeds, scan: KeptScan | None = None
) -> Found:
    check = await check_kept(db, kept, needs, scan or KeptScan())
    assert "CANARY" not in repr(check)
    return [(problem.path, problem.code) for problem in check.problems]


# --- what is known of the kept files --------------------------------------------------


async def test_the_facts_of_the_kept_files(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    files = [draft_file("a", 2), draft_file("b", 3), draft_file("c", 4)]
    version = await _version(db, root, user_id, files)

    kept = await kept_files(db, version, [1, 3])

    assert (kept.version_id, kept.ordinals, kept.source_count) == (version, (1, 3), 3)
    assert kept.record_count == 6
    assert kept.byte_size == len(files[0].content) + len(files[2].content)
    assert (await kept_files(db, version, [4, 2, 2])).ordinals == (2,)


async def test_a_task_without_a_dataset_starts_a_new_one(db: AsyncSession) -> None:
    first, second = [await kept_files(db, None, []) for _ in range(2)]

    assert (first.version_id, first.ordinals, first.record_count, first.byte_size) == (
        None,
        (),
        0,
        0,
    )
    assert first.dataset_id != second.dataset_id


async def test_the_facts_are_read_without_a_name(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    version = await _version(db, root, user_id, [canary_file()])

    with sent_statements(db.get_bind()) as sent:  # type: ignore[arg-type]
        kept = await kept_files(db, version, [1])
    with sent_statements(db.get_bind()) as read:  # type: ignore[arg-type]
        await check_kept(db, kept, _needs("text"), KeptScan(filled=(NamedColumn(ROLE, "text"),)))

    assert "-> 'columns'" in sent[-2]
    assert sent[-1].startswith("SELECT dataset_version.state FROM dataset_version ")
    assert "classification_manifest" not in " ".join(sent)
    assert "dataset_item" not in " ".join(sent)
    assert not any(forbidden_statement(each, "getTaskLabelPreview") for each in read)
    assert "source_name" not in " ".join([*sent, *read])
    assert "CANARY" not in repr(kept)


# --- the limits count the kept files --------------------------------------------------


@pytest.mark.parametrize(
    ("counts", "problems"),
    [
        ({"record_count": 199_998}, []),
        ({"record_count": 199_999}, [(("sources",), "too_many_records")]),
        ({"ordinals": tuple(range(1, 10))}, []),
        ({"ordinals": tuple(range(1, 11))}, [(("dataset",), "too_many_files")]),
    ],
    ids=["records-fit", "records-over", "files-fit", "files-over"],
)
async def test_the_limits_count_both(root: Path, counts: dict[str, Any], problems: Found) -> None:
    """Scenarios: 合起來剛好與超過上限; 檔案數與合計大小."""
    kept = dataclasses.replace(KeptFiles(), **counts)

    assert await _new(root, [source_file([{"a": 1}] * 2, public=["a"])], kept) == problems


async def test_the_total_size_counts_both(root: Path) -> None:
    """Scenario: 檔案數與合計大小."""
    file = source_file([{"a": 1}] * 2, public=["a"])
    room = 400 * MB - len(file.content)

    assert await _new(root, [file], KeptFiles(byte_size=room)) == []
    assert await _new(root, [file], KeptFiles(byte_size=room + 1)) == [
        (("sources",), "total_too_large")
    ]


async def test_one_new_record_is_enough_next_to_a_kept_one(root: Path) -> None:
    file = source_file([{"a": 1}], public=["a"])

    assert await _new(root, [file], KeptFiles(record_count=1)) == []
    assert await _new(root, [file], KeptFiles()) == [(("sources",), "too_few_records")]


# --- the columns ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "record",
    [{"text": "x"}, {"text": "x", "gold": "g", "more": 1}, {"text": "x", "golden": "g"}],
    ids=["one-less", "one-more", "renamed"],
)
async def test_new_files_with_other_columns(
    db: AsyncSession, root: Path, user_id: uuid.UUID, record: dict[str, Any]
) -> None:
    """Scenario: 追加的檔案欄位不同."""
    rows = [{"text": "x", "gold": "CANARY"}] * 2
    version = await _version(
        db, root, user_id, [source_file(rows, public=["text"], other=["gold"])]
    )
    kept = await kept_files(db, version, [1])
    other = [name for name in record if name != "text"]

    found = await _new(
        root, [source_file([record] * 2, public=["text"], other=other)], kept, needs=_needs("text")
    )

    assert found == [(("sources", 0), "columns_differ")]


async def test_a_renamed_column_in_use_is_still_one_answer(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    version = await _version(db, root, user_id, [source_file([{"a": 1}] * 2, public=["a"])])
    kept = await kept_files(db, version, [1])
    needs = dataclasses.replace(_needs("a"), filled=frozenset({"a"}))

    found = await _new(root, [source_file([{"b": 1}] * 2, public=["b"])], kept, needs=needs)

    assert found == [(("sources", 0), "columns_differ")]


async def test_the_same_columns_in_another_order_are_the_same(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    first = source_file([{"a": 1, "g": 2}] * 2, public=["a"], other=["g"])
    version = await _version(db, root, user_id, [source_file(b"[]"), first])
    kept = await kept_files(db, version, [1, 2])

    found = await _new(
        root, [source_file([{"g": 1, "a": 2}], public=["g"], other=["a"]), source_file(b"[]")], kept
    )

    assert found == []


async def test_kept_files_without_records_say_nothing_of_the_columns(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    files = [source_file(b"[]", public=["z"]), source_file([{"a": 1}] * 2, public=["a"])]
    version = await _version(db, root, user_id, files)
    kept = await kept_files(db, version, [1])

    assert await _kept_problems(db, kept, _needs("b")) == []
    new = [source_file([{"b": 1}] * 2, public=["b"])]
    assert await _new(root, new, kept, needs=_needs("b")) == []
    assert await _new(root, new, kept, needs=_needs("c")) == [(ROLE, "not_a_column")]


async def test_a_protected_column_and_none_get_one_answer(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    """Scenario: 不存在與受保護的欄位得到同一個答案; public in one file only is not public."""
    rows = [{"text": "x", "half": "h", "gold": "g"}] * 2
    files = [
        source_file(rows, public=["text", "half"], answer=["gold"]),
        source_file(rows, public=["text"], answer=["gold"], other=["half"]),
    ]
    version = await _version(db, root, user_id, files)
    kept = await kept_files(db, version, [1, 2])

    answers = [await _kept_problems(db, kept, _needs(n)) for n in ("gold", "ghost", "half")]

    assert answers == [[(ROLE, "not_a_column")]] * 3
    assert await _kept_problems(db, kept, _needs("text")) == []
    # What a file that goes protects does not matter.
    assert await _kept_problems(db, await kept_files(db, version, [1]), _needs("half")) == []


async def test_a_column_that_cannot_be_used_is_not_looked_into(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    version = await _version(
        db, root, user_id, [source_file([{"t": 1, "gold": None}] * 2, public=["t"], other=["gold"])]
    )
    kept = await kept_files(db, version, [1])
    scan = [KeptScan(filled=(NamedColumn(ROLE, name),)) for name in ("gold", "ghost")]

    with sent_statements(db.get_bind()) as sent:  # type: ignore[arg-type]
        found = [
            await _kept_problems(db, kept, _needs(name), each)
            for name, each in zip(("gold", "ghost"), scan, strict=True)
        ]

    assert found == [[(ROLE, "not_a_column")]] * 2
    assert not any("dataset_item" in each for each in sent)


async def test_the_public_columns_in_order(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    rows = [{"2": "a", "1": "b", "g": "c"}] * 2
    files = [
        source_file(b"[]", public=["1", "2"]),
        source_file(rows, public=["2", "1"], answer=["g"]),
        source_file(rows, public=["1", "2", "g"]),
    ]
    version = await _version(db, root, user_id, files)

    assert await usable_columns(db, version) == ("2", "1")
    check = await check_kept(db, await kept_files(db, version, [3]), _needs("1"), KeptScan())
    assert check.public == ("1", "2", "g")


# --- values that are missing ----------------------------------------------------------


async def test_the_missing_values_of_a_new_input(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    rows = [{"t": 1, "note": "x"}] * 3
    files = [
        source_file([*rows, {"t": 2, "note": " "}], public=["t", "note"]),
        source_file([{"t": 1}, *rows], public=["t", "note"]),
    ]
    version = await _version(db, root, user_id, files)
    kept = await kept_files(db, version, [1, 2])
    needs = ColumnNeeds(existing=(NamedColumn(ROLE, "t"), NamedColumn(("fieldRoles", 1), "note")))

    unasked = await _kept_problems(db, kept, needs)
    asked = await _kept_problems(db, kept, needs, KeptScan(filled=(needs.existing[1],)))

    assert unasked == []
    assert asked == [
        (("fieldRoles", 1), "missing_value"),
        (("kept", 1, "records", 4), "missing_value"),
        (("kept", 2, "records", 1), "missing_value"),
    ]


async def test_the_scan_stops_at_twenty(db: AsyncSession, root: Path, user_id: uuid.UUID) -> None:
    """The first two pages hold ten each; neither the third nor the second file is read."""
    page = [{"t": 1, "note": None}] * 10 + [{"t": 1, "note": "x"}] * (WRITE_BATCH_ROWS - 10)
    version = await _version(db, root, user_id, [source_file(page * 3, public=["t", "note"])] * 2)
    kept = await kept_files(db, version, [1, 2])
    needs = _needs("note")

    with sent_statements(db.get_bind()) as sent:  # type: ignore[arg-type]
        found = await _kept_problems(db, kept, needs, KeptScan(filled=needs.existing))

    places = [first + row for first in (1, WRITE_BATCH_ROWS + 1) for row in range(10)]
    rows = [(("kept", 1, "records", row), "missing_value") for row in places]
    assert found == [(ROLE, "missing_value"), *rows]
    assert sum("BETWEEN" in statement for statement in sent) == 2


# --- the fields inside a conversation -------------------------------------------------


@pytest.fixture
async def talks(db: AsyncSession, root: Path, user_id: uuid.UUID) -> uuid.UUID:
    """Two files with ``turns``; only the first one's have a ``speaker``."""
    return await _version(
        db, root, user_id, [_turns(2, "text", "speaker"), _turns(2, "text", "turn_id")]
    )


async def test_what_is_left_after_a_file_goes_has_to_have_the_field(
    db: AsyncSession, talks: uuid.UUID
) -> None:
    """Scenario: 移除唯一有發言者的檔案."""
    needs = _thread("text", "speaker")
    last = KeptScan(is_whole=True)

    left = await _kept_problems(db, await kept_files(db, talks, [2]), needs, last)

    assert left == [(("threadFields", "speaker"), "not_a_column")]
    assert await _kept_problems(db, await kept_files(db, talks, [1]), needs, last) == []
    assert await _kept_problems(db, await kept_files(db, talks, [2]), _thread("text"), last) == []


async def test_files_that_are_only_added_do_not_need_the_field(
    db: AsyncSession, root: Path, talks: uuid.UUID
) -> None:
    """Scenario: 追加沒有發言者的檔案."""
    needs = _thread("text", "speaker")
    kept = await kept_files(db, talks, [1, 2])
    with sent_statements(db.get_bind()) as sent:  # type: ignore[arg-type]
        check = await check_kept(
            db, kept, needs, KeptScan(known_nested=frozenset({"text", "speaker"}))
        )

    assert check.problems == ()
    assert not any("dataset_item" in statement for statement in sent)
    assert await _new(root, [_turns(1, "text")], check.kept, needs=needs) == []


async def test_a_new_file_may_bring_the_field_a_removed_one_had(
    db: AsyncSession, root: Path, talks: uuid.UUID
) -> None:
    """Scenario: 同時移除與追加."""
    needs = _thread("text", "speaker")
    check = await check_kept(db, await kept_files(db, talks, [2]), needs, KeptScan())

    assert (check.problems, check.kept.nested_found) == ((), frozenset({"text"}))
    assert await _new(root, [_turns(1, "speaker")], check.kept, needs=needs) == []
    assert await _new(root, [_turns(1, "text")], check.kept, needs=needs) == [
        (("threadFields", "speaker"), "not_a_column")
    ]


async def test_a_conversation_that_is_none(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    rows = [{"turns": value} for value in ("words", [], ["words"], {"text": 1})]
    version = await _version(db, root, user_id, [source_file(rows, public=["turns"])])

    found = await _kept_problems(
        db, await kept_files(db, version, [1]), _thread("text"), KeptScan(is_whole=True)
    )

    assert found == [(("threadFields", "text"), "not_a_column")]
