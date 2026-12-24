"""``POST /api/v1/tasks``: the parts of a request that holds a dataset (spec task-creation
"建立請求的形狀", "只帶一半的資料集不當成舊表單", "建立任務時就匯入並定版").

A shape that is wrong is ``422`` and names no file; parts that do not belong together are
``400``; and a caller without the permission is refused before the body is read.
"""

import io
import json
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.permissions import PermissionKey
from app.modules.task.multipart_form import ReceivedFile
from app.modules.task.schemas import (
    TaskCreateDatasetFile,
    TaskCreateFields,
    TaskCreateForm,
)
from tests.factories.datasets import CANARIES, canary_file, source_file
from tests.support.browser import Browser
from tests.support.profile import assert_error, turn_off
from tests.support.task_create import CREATE, FilePart, form_parts, payload, send_create
from tests.support.task_create_dataset import (
    assert_nothing_left,
    dataset_fields,
    dataset_parts,
    plain_file,
    problems_of,
    send_dataset,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

SOURCE: FilePart = ("datasetFiles", "CANARY.json", b'[{"text":"a"},{"text":"b"}]')
EVIDENCE: FilePart = ("reviewEvidence", "CANARY.md", b"CANARY")


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


def _dataset_with(change: dict[str, Any]) -> dict[str, Any]:
    dataset = dataset_fields([plain_file()])
    dataset["files"][0].update(change)
    return dataset


@pytest.mark.parametrize(
    ("dataset", "files"),
    [
        (dataset_fields([plain_file()] * 11), [SOURCE] * 11),
        (dataset_fields([plain_file()]), [SOURCE] + [EVIDENCE] * 11),
        (
            dataset_fields([plain_file()]),
            [("datasetFiles", "CANARY:b.json", SOURCE[2])],
        ),
        ({**dataset_fields([plain_file()]), "CANARY-note": 1}, [SOURCE]),
        (_dataset_with({"CANARY-note": 1}), [SOURCE]),
        (
            _dataset_with({"review": {"outcome": "CANARY", "basis": "x", "evidenceIndex": None}}),
            [SOURCE],
        ),
        (_dataset_with({"review": {"outcome": "no_sensitive_content", "basis": "x"}}), [SOURCE]),
        ({}, [SOURCE]),
    ],
    ids=[
        "eleven-files",
        "eleven-documents",
        "file-name",
        "undeclared-key",
        "undeclared-key-of-a-file",
        "outcome",
        "no-evidence-index",
        "no-files-key",
    ],
)
async def test_a_wrong_shape_is_invalid_and_names_no_file(
    member: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    dataset: dict[str, Any],
    files: list[FilePart],
) -> None:
    """Scenario: 來源檔的檔名或段數不合法."""
    response = await send_create(member, payload(dataset=dataset), files)

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert body["errors"]
    assert "CANARY" not in response.text
    await assert_nothing_left(audit_db, tmp_path / "uploads")


@pytest.mark.parametrize(
    ("dataset", "files"),
    [
        (None, [SOURCE]),
        (dataset_fields([plain_file()]), []),
        (dataset_fields([plain_file()]), [SOURCE, SOURCE]),
        (None, [EVIDENCE]),
        ({"files": []}, []),
        (None, []),
    ],
    ids=["only-files", "only-payload", "one-for-two", "only-documents", "no-file", "none"],
)
async def test_a_creation_without_a_whole_dataset_is_refused(
    member: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    dataset: dict[str, Any] | None,
    files: list[FilePart],
) -> None:
    """Scenario: 只帶一半; and neither half, however few records the payload declares."""
    response = await send_create(member, payload(dataset=dataset, datasetRecordCount=1), files)

    assert problems_of(response) == [("payload.dataset", "incomplete_dataset")]
    assert "CANARY" not in response.text
    await assert_nothing_left(audit_db, tmp_path / "uploads")


async def test_a_creation_that_passes_the_page_by_is_refused(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-02-S253] Scenario: 繞過畫面也擋得住."""
    records = [{"text": "CANARY", "CANARY-column": "CANARY"}] * 3
    left_out = source_file(records, public=["text"])
    protected = source_file(records, public=["CANARY-column"], other=["text"])

    refused = [
        await send_dataset(member, [left_out]),
        await send_dataset(member, [protected]),
        await send_create(member, parts=form_parts(payload())),
    ]

    codes = [[code for _, code in problems_of(response)] for response in refused]
    assert codes == [["unclassified_column"], ["role_not_public"], ["incomplete_dataset"]]
    for response in refused:
        assert "CANARY" not in response.text
    await assert_nothing_left(audit_db, tmp_path / "uploads")


class _Endless:
    """A body of a declared 400 MB that notes whether anyone read it."""

    def __init__(self) -> None:
        self.read = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        self.read += 1
        yield b"x"


async def test_without_the_permission_nothing_is_received(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 沒有權限時不收檔案."""
    waiting = tmp_path / "waiting"
    waiting.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(waiting))
    member = await sign_in(audit_client, audit_db, "a@example.com")
    headers = {
        "Content-Type": "multipart/form-data; boundary=x",
        "Content-Length": str(400 * 1024 * 1024),
        "Idempotency-Key": "3f0c8a52-6f0e-4f0a-9a44-0a7c2f3b1d10",
    }

    refused, anonymous = _Endless(), _Endless()

    await turn_off(matrix_db, "user", PermissionKey.TASK_CREATE)
    forbidden = await member.request("POST", CREATE, csrf=True, content=refused, headers=headers)
    signed_out = await Browser(audit_client).request(
        "POST", CREATE, content=anonymous, headers=headers
    )

    assert_error(forbidden, 403, "PERMISSION_DENIED")
    assert_error(signed_out, 401, "AUTH_REQUIRED")
    assert (refused.read, anonymous.read) == (0, 0)
    assert list(waiting.iterdir()) == []
    await assert_nothing_left(audit_db, tmp_path / "uploads")


async def test_a_dataset_file_name_with_a_path_is_invalid(member: Browser) -> None:
    for name in ("../CANARY.json", "a\\CANARY.json"):
        response = await send_create(
            member, payload(dataset=dataset_fields([plain_file()])), [("datasetFiles", name, b"[]")]
        )
        assert_error(response, 422, "VALIDATION_FAILED")
        assert "CANARY" not in response.text


def test_the_read_form_prints_no_name_and_no_content() -> None:
    file = canary_file()
    fields = TaskCreateFields.model_validate(payload(dataset=dataset_fields([file])))
    stream = io.BytesIO(b"CANARY")
    received = TaskCreateDatasetFile(0, "CANARY.json", stream, 6, "CANARY")
    form = TaskCreateForm(fields, (), (received,), (received,))
    part = ReceivedFile("datasetFiles", 0, "CANARY.json", stream, 6, "CANARY")

    assert "CANARY" not in repr(form) + str(form) + repr(part)
    assert CANARIES["basis"] in json.dumps(fields.model_dump(mode="json"))
    assert "CANARY" not in repr(fields.dataset)


def test_the_request_helpers_send_what_they_describe() -> None:
    """The support module is used by every dataset test, so its shape is pinned once."""
    parts = form_parts(None, dataset_parts([canary_file(), plain_file()]))

    assert [name for name, _ in parts] == ["payload", *["datasetFiles"] * 2, "reviewEvidence"]
    assert send_dataset.__name__ == "send_dataset"
