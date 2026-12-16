"""``POST /api/v1/tasks``: the size and part count of one request (spec task-creation
"建立請求的形狀", "請求超過總量上限"; api-contract §createTask Request).

The total limit counts the bytes of the parts' content, not the multipart framing: a
request whose ``payload`` and twenty attachments are each at their own limit is within
it, and one more content byte is ``413``. More than one ``payload`` and twenty
attachments is ``422``, however the ``payload`` is sent. Small limits are served through
the request-limit dependency so the boundary is cheap to reach.
"""

import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_form import (
    TaskCreateRequestLimits,
    get_task_create_request_limits,
)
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
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

SMALL = TaskCreateRequestLimits(payload_max_bytes=2048, attachment_max_bytes=256)
GROUPS = ("annotatorAttachments", "reviewerAttachments")


@pytest.fixture
async def member(client: httpx.AsyncClient, account_db: AsyncSession) -> Browser:
    return await sign_in(client, account_db, "a@example.com")


@pytest.fixture
def small_limits(app: FastAPI) -> Iterator[TaskCreateRequestLimits]:
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
    app.dependency_overrides[get_task_create_request_limits] = lambda: SMALL
    yield SMALL
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limits are configuration
    app.dependency_overrides.pop(get_task_create_request_limits, None)


def _payload_of(size: int) -> str:
    """A valid ``payload`` padded with trailing JSON whitespace to exactly ``size`` bytes."""
    text = json.dumps(payload())
    assert len(text.encode()) <= size
    return text + " " * (size - len(text.encode()))


def _pdf_of(size: int) -> bytes:
    return b"%PDF-" + b" " * (size - 5)


def _full(extra: int = 0) -> list[FilePart]:
    files: list[FilePart] = [
        (group, f"g{i}.pdf", _pdf_of(SMALL.attachment_max_bytes))
        for group in GROUPS
        for i in range(10)
    ]
    group, name, content = files[-1]
    files[-1] = (group, name, content + b" " * extra)
    return files


async def test_every_part_at_its_limit_fits_the_total(
    member: Browser, small_limits: TaskCreateRequestLimits
) -> None:
    """A payload and twenty attachments, each at its own limit, are within the total."""
    response = await send_create(
        member, parts=form_parts(_payload_of(SMALL.payload_max_bytes), _full())
    )

    assert SMALL.content_max_bytes == 2048 + 20 * 256
    assert response.status_code == 201, response.text


async def test_one_content_byte_over_the_total_is_too_large(
    member: Browser,
    account_db: AsyncSession,
    tmp_path: Path,
    small_limits: TaskCreateRequestLimits,
) -> None:
    """Scenario: 請求超過總量上限 (one content byte over a lowered limit)."""
    response = await send_create(
        member, parts=form_parts(_payload_of(SMALL.payload_max_bytes), _full(extra=1))
    )

    assert_error(response, 413, "TASK_CREATE_REQUEST_TOO_LARGE")
    await assert_nothing_written(account_db, tmp_path / "uploads")


@pytest.mark.parametrize("as_file", [False, True], ids=["field payload", "file payload"])
async def test_more_than_a_payload_and_twenty_attachments_is_invalid(
    member: Browser, account_db: AsyncSession, tmp_path: Path, as_file: bool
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
    await assert_nothing_written(account_db, tmp_path / "uploads")
