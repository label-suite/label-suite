"""The limits of a dataset at their exact edge, through ``POST /api/v1/tasks``.

Scenario 繞過畫面也不能超過上限 (dataset-ingestion "資料集的上限在平台端再擋一次").
Each request breaks one limit and no other. The total size is tested with a lowered constant;
everything else with the real one.
"""

import json
import tempfile
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset import import_plan
from tests.factories.datasets import SourceFile, source_file
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create_dataset import (
    assert_nothing_left,
    dataset_counts,
    plain_file,
    problems_of,
    send_dataset,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

RECORD = b'{"text":"a"}'


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


def _of(*records: bytes) -> SourceFile:
    return source_file(b"[" + b",".join(records) + b"]", public=["text"])


def _wide() -> SourceFile:
    names = ["text", *(f"c{number}" for number in range(1_000))]
    row = json.dumps(dict.fromkeys(names, "a")).encode()
    return source_file(b"[" + row + b"," + row + b"]", public=names[:1_000])


def _too_large() -> SourceFile:
    room = 1024 * 1024 + 1 - len(b'{"text":""}')
    return _of(RECORD, b'{"text":"' + b"a" * room + b'"}')


@pytest.mark.parametrize(
    ("files", "expected"),
    [
        (lambda: [_of(*[RECORD] * 200_000), _of(RECORD)], ("datasetFiles", "too_many_records")),
        (lambda: [_wide()], ("datasetFiles.0", "too_many_columns")),
        (lambda: [_too_large()], ("datasetFiles.0.records.2", "record_too_large")),
    ],
    ids=["200001-records", "1001-columns", "one-byte-over-1-MB"],
)
async def test_one_past_a_limit_refuses_the_creation(
    member: Browser, audit_db: AsyncSession, tmp_path: Path, files: object, expected: object
) -> None:
    """[03-02-S264] Scenario: 繞過畫面也不能超過上限, kinds (3) to (5)."""
    response = await send_dataset(member, files())  # type: ignore[operator]

    assert problems_of(response) == [expected]
    await assert_nothing_left(audit_db, tmp_path / "uploads")


async def test_eleven_files_are_a_wrong_shape(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-02-S264] Scenario: 繞過畫面也不能超過上限, kind (1)."""
    response = await send_dataset(member, [plain_file()] * 11)

    assert_error(response, 422, "VALIDATION_FAILED")
    await assert_nothing_left(audit_db, tmp_path / "uploads")


async def test_one_byte_past_the_total_refuses_the_creation(
    member: Browser, audit_db: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """[03-02-S264] Scenario: 繞過畫面也不能超過上限, kind (2)."""
    files = [plain_file(), plain_file()]
    size = sum(len(file.content) for file in files)
    assert import_plan.MAX_TOTAL_BYTES == 400 * 1024 * 1024

    # nosemgrep: label-suite-test-self-mock-object -- T4 lower limit, 400 MB is too much for a test
    monkeypatch.setattr(import_plan, "MAX_TOTAL_BYTES", size - 1)
    over = await send_dataset(member, files)
    assert problems_of(over) == [("datasetFiles", "total_too_large")]
    await assert_nothing_left(audit_db, tmp_path / "uploads")

    # nosemgrep: label-suite-test-self-mock-object -- T4 lower limit, 400 MB is too much for a test
    monkeypatch.setattr(import_plan, "MAX_TOTAL_BYTES", size)
    assert (await send_dataset(member, files)).status_code == 201


async def test_exactly_two_hundred_thousand_records_and_one_that_is_none(
    member: Browser, audit_db: AsyncSession
) -> None:
    """[03-02-S264] Scenario: 繞過畫面也不能超過上限, kind (6)."""
    response = await send_dataset(member, [_of(*[RECORD] * 100_000, b"1", *[RECORD] * 100_000)])

    assert response.status_code == 201, response.text
    assert response.json()["data"]["datasetRecordCount"] == 200_000
    counts = await dataset_counts(audit_db)
    assert counts["dataset_item"] == counts["dataset_item_private"] == 200_000


async def test_names_outside_the_records_have_no_limit_together(
    member: Browser, audit_db: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 紀錄外面的物件有大量欄位."""
    waiting = tmp_path / "waiting"
    waiting.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(waiting))
    words = [b'"CANARY%06d":1' % number for number in range(200_000)]

    def around(*more: bytes) -> SourceFile:
        content = b'{"vocabulary":{%b},"data":[%b,%b]}' % (
            b",".join([*words, *more]),
            RECORD,
            RECORD,
        )
        return source_file(content, public=["text"])

    for last, code in (
        (words[0], "duplicate_field"),
        (b'"%b":1' % (b"x" * (1024 * 1024 + 1)), "column_name_too_long"),
    ):
        refused = await send_dataset(member, [around(last)], rowSource=["data"])
        assert problems_of(refused) == [("datasetFiles.0", code)]
        assert "CANARY" not in refused.text
        await assert_nothing_left(audit_db, tmp_path / "uploads")
        assert list(waiting.iterdir()) == []

    created = await send_dataset(member, [around()], rowSource=["data"])

    assert created.status_code == 201, created.text
    assert list(waiting.iterdir()) == []
