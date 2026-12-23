"""``POST /api/v1/tasks``: the size and part count of one request (spec task-creation
"建立請求的形狀", "請求超過總量上限"; api-contract §createTask Request).

The total limit counts the bytes of the parts' content, not the multipart framing: a
request whose ``payload``, twenty attachments, source files and supporting documents are
each at their own limit is within it, and one more content byte is ``413``. A file over its
own limit while the total still fits is a ``400`` that names it. More than one
``payload`` and twenty attachments is ``422``, however the ``payload`` is sent.
Small limits are served through the request-limit dependency so the boundary is cheap to
reach.
"""

import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_form import (
    get_task_create_request_limits,
    task_create_limits,
)
from app.modules.task.multipart_form import FormLimits
from tests.factories.datasets import SourceFile, source_file
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import (
    PDF,
    FilePart,
    assert_nothing_written,
    form_parts,
    payload,
    send_create,
)
from tests.support.task_create_dataset import (
    PLAIN_ROLES,
    dataset_fields,
    dataset_parts,
    problems_of,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

SMALL_FILE, SMALL_DATASET = 256, 4000
SMALL = task_create_limits(
    payload_max_bytes=8192, attachment_max_bytes=SMALL_FILE, dataset_max_bytes=SMALL_DATASET
)
GROUPS = ("annotatorAttachments", "reviewerAttachments")


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


@pytest.fixture
def small_limits(app: FastAPI) -> Iterator[FormLimits]:
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
    app.dependency_overrides[get_task_create_request_limits] = lambda: SMALL
    yield SMALL
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
    app.dependency_overrides.pop(get_task_create_request_limits, None)


def _sources() -> list[SourceFile]:
    """Ten files with a document each: together at the limits of both."""
    size, records = SMALL_DATASET // 10, b'[{"text":"a"},{"text":"b"}'
    content = records + b" " * (size - len(records) - 1) + b"]"
    document = ("proof.pdf", _pdf_of(SMALL_FILE))
    return [source_file(content, public=["text"], evidence=document)] * 10


def _payload_of(size: int) -> str:
    """A valid ``payload`` padded with trailing JSON whitespace to exactly ``size`` bytes."""
    dataset = dataset_fields(_sources())
    text = json.dumps(payload(fieldRoles=PLAIN_ROLES, samplingValue=1, dataset=dataset))
    assert len(text.encode()) <= size
    return text + " " * (size - len(text.encode()))


def _pdf_of(size: int) -> bytes:
    return b"%PDF-" + b" " * (size - 5)


def _full(extra: int = 0) -> list[FilePart]:
    files: list[FilePart] = [
        (group, f"g{i}.pdf", _pdf_of(SMALL_FILE)) for group in GROUPS for i in range(10)
    ]
    files += dataset_parts(_sources())
    group, name, content = files[-1]
    files[-1] = (group, name, content + b" " * extra)
    return files


async def test_every_part_at_its_limit_fits_the_total(
    member: Browser, small_limits: FormLimits
) -> None:
    """A payload, every attachment, source file and document at its limit are within it."""
    response = await send_create(
        member, parts=form_parts(_payload_of(SMALL.payload_max_bytes), _full())
    )

    assert SMALL.content_max_bytes == 8192 + 30 * SMALL_FILE + SMALL_DATASET
    assert get_task_create_request_limits().content_max_bytes == 1002 * 1024 * 1024
    assert response.status_code == 201, response.text


async def test_a_file_over_its_own_limit_is_refused_before_the_total_is(
    member: Browser, audit_db: AsyncSession, tmp_path: Path, small_limits: FormLimits
) -> None:
    """The rest of the request is not read, so only this file is named."""
    files = _full()
    group, name, content = files[10]
    files[10] = (group, name, content + b" ")

    response = await send_create(member, parts=form_parts(_payload_of(4096), files))

    assert problems_of(response) == [("reviewerAttachments.0", "too_large")]
    await assert_nothing_written(audit_db, tmp_path / "uploads")


async def test_one_content_byte_over_the_total_is_too_large(
    member: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    small_limits: FormLimits,
) -> None:
    """Scenario: 請求超過總量上限 (one content byte over a lowered limit)."""
    response = await send_create(
        member, parts=form_parts(_payload_of(SMALL.payload_max_bytes), _full(extra=1))
    )

    assert_error(response, 413, "TASK_CREATE_REQUEST_TOO_LARGE")
    await assert_nothing_written(audit_db, tmp_path / "uploads")


@pytest.mark.parametrize("as_file", [False, True], ids=["field payload", "file payload"])
async def test_more_than_a_payload_and_twenty_attachments_is_invalid(
    member: Browser, audit_db: AsyncSession, tmp_path: Path, as_file: bool
) -> None:
    """A payload and twenty-one attachments are 422, not 400 too_many_attachments."""
    files: list[FilePart] = [("annotatorAttachments", f"a{i}.pdf", PDF) for i in range(11)]
    files += [("reviewerAttachments", f"r{i}.pdf", PDF) for i in range(10)]
    parts = form_parts(None, files)
    if as_file:
        parts[0] = ("payload", ("blob", json.dumps(payload()).encode(), "application/json"))

    response = await send_create(member, parts=parts)

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert body["errors"]
    await assert_nothing_written(audit_db, tmp_path / "uploads")
