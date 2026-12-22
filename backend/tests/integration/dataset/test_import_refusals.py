"""Imports that are refused: the code and the place, nothing left behind, nothing leaked.

Spec ``dataset-ingestion`` "讀不了的檔案或紀錄整次拒絕", "切分只收六種寫法" and the limits that need
several files. The problems name positions only.
"""

import dataclasses
import io
import uuid
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.modules.dataset.classification import ColumnNeeds, DatasetProblem
from app.modules.dataset.errors import DatasetImportRefusedError
from app.modules.dataset.models import Dataset
from tests.conftest import make_test_settings
from tests.factories.datasets import (
    SourceFile,
    canary_file,
    import_draft,
    import_service,
    source_file,
    upload,
)
from tests.integration.dataset_rows import write_user
from tests.support.task_create import stored_files

pytestmark = pytest.mark.integration


@pytest.fixture
async def db(dataset_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(dataset_engine, expire_on_commit=False)() as session:
        yield session


@pytest.fixture
async def user_id(dataset_engine: AsyncEngine) -> uuid.UUID:
    return await write_user(dataset_engine, "creator@example.com")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


async def _refused(
    root: Path, files: list[SourceFile], needs: ColumnNeeds | None = None
) -> list[tuple[tuple[str | int, ...], str]]:
    """Prepare files that must be refused and return the problems."""
    service = import_service(root)
    sent = upload(files, needs=needs)
    assert service.check(sent.files, sent.evidence, sent.plan) == []
    with pytest.raises(DatasetImportRefusedError) as caught:
        await service.prepare(sent.files, sent.plan)
    assert "CANARY" not in repr(caught.value) + str(caught.value) + repr(caught.value.problems)
    assert caught.value.__cause__ is None and caught.value.__context__ is None
    return [(problem.path, problem.code) for problem in caught.value.problems]


OK_FILE = source_file([{"a": 1}, {"a": 2}], public=["a"])


@pytest.mark.parametrize("written", ["CANARY-holdout", "Train", " test", "dev"])
async def test_an_unknown_split_refuses_the_import(root: Path, written: str) -> None:
    """[05-03-S17] Scenario: 切分只收三個值."""
    rows = [{"s": "test"}, {"s": "train"}, {"s": written}]

    problems = await _refused(root, [source_file(rows, split=["s"])])

    assert problems == [(("sources", 0, "records", 3), "unknown_split")]


@pytest.mark.parametrize(
    ("content", "code"),
    [
        (b'[{"a":"\xa4\xa4"}]', "not_utf8"),
        (b" \n\t", "invalid_json"),
        (b"", "invalid_json"),
        (b'{"CANARY":[{"a":1}]}', "record_source_missing"),
        (b'[{"a":1,"CANARY":2}]', "columns_differ"),
    ],
    ids=["not-utf8", "blank", "empty", "no-list", "other-columns"],
)
async def test_a_file_that_cannot_be_used(root: Path, content: bytes, code: str) -> None:
    """Scenario: 檔案本身讀不了."""
    public = ["a", "CANARY"] if code == "columns_differ" else ["a"]

    problems = await _refused(root, [OK_FILE, source_file(content, public=public)])

    assert problems == [(("sources", 1), code)]


async def test_only_the_first_problems_of_a_code_are_reported(root: Path) -> None:
    """Scenario: 問題很多時只列前幾筆."""
    rows = [{"s": "CANARY-SPLIT"}] * 5_000

    problems = await _refused(root, [source_file(rows, split=["s"])])

    assert problems == [(("sources", 0, "records", row), "unknown_split") for row in range(1, 21)]


async def test_a_whole_import_reports_two_hundred_problems_at_most(root: Path) -> None:
    broken = b",".join(
        [b'{"a":1,"a":2}', b'{"a":1e999}', b'{"a":' + b"[" * 100 + b"]" * 100 + b"}"] * 30
    )
    files = [source_file(b"[" + broken + b"]", public=["a"])] * 9

    problems = await _refused(root, files)

    assert len(problems) == 200
    assert [path[1] for path, _ in problems] == sorted(int(path[1]) for path, _ in problems)


async def test_a_needed_column_must_have_a_value(root: Path) -> None:
    """Scenario: 輸入或背景有缺值."""
    rows = [{"CANARY": "x"}] * 3 + [{"CANARY": None}]
    needs = ColumnNeeds(filled=frozenset({"CANARY"}))

    problems = await _refused(root, [source_file(rows, public=["CANARY"])], needs)

    assert problems == [(("sources", 0, "records", 4), "missing_value")]


async def test_one_record_in_all_is_too_few(root: Path) -> None:
    """Scenario: 合計少於兩筆."""
    problems = await _refused(
        root, [source_file([{"a": 1}, "x"], public=["a"]), source_file(b"[]")]
    )

    assert problems == [(("sources",), "too_few_records")]


async def test_problems_come_from_the_whole_to_the_record(root: Path) -> None:
    files = [
        source_file([{"s": "nope", "x": 1}], split=["s"]),
        source_file(b"not json", split=["s"]),
        source_file([{"s": "nope"}], public=["gone"], split=["s"]),
    ]

    problems = await _refused(root, files)

    assert problems == [
        (("files", 0, "classification"), "unclassified_column"),
        (("files", 2, "classification", "public", 0), "not_a_column"),
        (("sources", 1), "invalid_json"),
        (("sources", 2), "columns_differ"),
        (("sources", 0, "records", 1), "unknown_split"),
        (("sources", 2, "records", 1), "unknown_split"),
    ]


def test_declarations_are_checked_without_reading_a_file(root: Path) -> None:
    sent = upload([source_file([{"a": 1}], public=["a", "a"], basis=" ", name="made-up.txt")])
    [file] = sent.files
    file.stream.close()

    problems = import_service(root).check(
        [dataclasses.replace(file, byte_size=400 * 1024 * 1024 + 1)], sent.evidence, sent.plan
    )

    assert [(problem.path, problem.code) for problem in problems] == [
        (("sources",), "total_too_large"),
        (("files", 0, "classification", "public", 1), "duplicate"),
        (("files", 0, "review", "basis"), "blank"),
        (("sources", 0), "unsupported_format"),
    ]


async def test_a_refused_import_leaves_nothing_behind(
    db: AsyncSession, root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    waiting = tmp_path / "waiting"
    waiting.mkdir()
    monkeypatch.setattr("tempfile.tempdir", str(waiting))

    await _refused(root, [OK_FILE, source_file(b"nope", public=["a"])])

    assert list(waiting.iterdir()) == []
    assert stored_files(root) == []
    assert await db.scalar(select(func.count()).select_from(Dataset)) == 0


async def test_a_document_that_is_not_what_it_says_leaves_no_file(root: Path) -> None:
    file = dataclasses.replace(canary_file(), evidence=("CANARY.pdf", b"CANARY, not a PDF"))
    service, sent = import_service(root), upload([file])

    with await service.prepare(sent.files, sent.plan) as prepared:
        with pytest.raises(DatasetImportRefusedError) as caught:
            await service.store(prepared, sent.evidence, uuid.uuid4())

    assert caught.value.problems == (DatasetProblem(("evidence", 0), "unsupported_format"),)
    assert "CANARY" not in repr(caught.value.problems)
    assert stored_files(root) == []


async def test_discarded_files_are_gone(root: Path) -> None:
    service, sent = import_service(root), upload([canary_file()])

    with await service.prepare(sent.files, sent.plan) as prepared:
        stored = await service.store(prepared, sent.evidence, uuid.uuid4())
    assert len(stored_files(root)) == 2
    stored.discard()

    assert stored_files(root) == []


async def test_an_import_logs_nothing_protected(
    db: AsyncSession,
    user_id: uuid.UUID,
    root: Path,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Even at DEBUG: the drivers log every bound value there, so they are pinned higher."""
    logs = capture_logs(make_test_settings(root.parent).model_copy(update={"log_level": "DEBUG"}))

    imported = await import_draft(db, root, user_id, [canary_file()])
    await _refused(root, [dataclasses.replace(canary_file(), content=b'[{"CANARY":CANARY}]')])

    assert "CANARY" not in repr(imported)
    assert "CANARY" not in logs.getvalue()
