"""A file over its own limit, or files over their group's, end the reading of a create request.

The total alone would let one 1,000 MB file onto the disk before a rule refused it
(backend-agent-rules B14). The body is sent in small chunks and never arrives as a whole, so
a test can tell how much was read.
"""

import json
import tempfile
from collections.abc import Iterator, Sequence

import pytest
from fastapi import Request

from app.core.schemas import RequestModel
from app.modules.task.creation_form import get_task_create_request_limits, task_create_limits
from app.modules.task.creation_options import (
    DATASET_FILE_MAX_BYTES,
    DATASET_TOTAL_MAX_BYTES,
    GUIDELINE_ATTACHMENT_MAX_BYTES,
)
from app.modules.task.errors import TaskCreateInvalidError, TaskSettingsInvalidError
from app.modules.task.multipart_form import (
    FormLimits,
    attachment_groups,
    guideline_form,
    multipart_form,
)

BOUNDARY = "part-limits-boundary"
CHUNK = 64
LIMITS = task_create_limits(
    attachment_max_bytes=1_000, dataset_file_max_bytes=2_000, dataset_max_bytes=3_000
)

Sent = Sequence[tuple[str, int]]
"""The files of a request: the form part and how many bytes."""


class Note(RequestModel):
    """A stand-in ``payload`` model."""

    note: str


class Sender:
    """Hands a request over in chunks of ``CHUNK`` bytes and counts the file bytes taken."""

    def __init__(self, files: Sent) -> None:
        payload = json.dumps({"note": "a"})
        self._head = (
            f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n{payload}\r\n'
        ).encode()
        self._files = files
        self.taken = 0

    def _chunks(self) -> Iterator[bytes]:
        yield self._head
        for index, (name, size) in enumerate(self._files):
            disposition = f'form-data; name="{name}"; filename="{index}.json"'
            yield f"--{BOUNDARY}\r\nContent-Disposition: {disposition}\r\n\r\n".encode()
            for start in range(0, size, CHUNK):
                length = min(CHUNK, size - start)
                self.taken += length
                yield b"x" * length
            yield b"\r\n"
        yield f"--{BOUNDARY}--\r\n".encode()

    def request(self) -> Request:
        chunks = self._chunks()

        async def receive() -> dict[str, object]:
            chunk = next(chunks, None)
            return {"type": "http.request", "body": chunk or b"", "more_body": chunk is not None}

        kind = f"multipart/form-data; boundary={BOUNDARY}".encode()
        scope = {
            "type": "http",
            "method": "POST",
            "path": "/",
            "headers": [(b"content-type", kind)],
            "query_string": b"",
        }
        return Request(scope, receive)


@pytest.fixture
def spooled(monkeypatch: pytest.MonkeyPatch) -> list[tempfile.SpooledTemporaryFile[bytes]]:
    """Collect every temporary file the parser opens."""
    opened: list[tempfile.SpooledTemporaryFile[bytes]] = []
    real = tempfile.SpooledTemporaryFile

    def recorded(*args: object, **kwargs: object) -> tempfile.SpooledTemporaryFile[bytes]:
        opened.append(real(*args, **kwargs))  # type: ignore[call-overload]
        return opened[-1]

    monkeypatch.setattr("starlette.formparsers.SpooledTemporaryFile", recorded)
    return opened


async def _read(files: Sent) -> tuple[list[int], Sender]:
    sender = Sender(files)
    async with multipart_form(sender.request(), Note, limits=LIMITS) as (_fields, received):
        return [file.byte_size for name in received for file in received[name]], sender


@pytest.mark.parametrize(
    ("files", "path", "code", "allowed"),
    [
        ([("datasetFiles", 50_000)], "datasetFiles.0", "too_large", 2_000),
        (
            [("datasetFiles", 10), ("datasetFiles", 2_001), ("datasetFiles", 900)],
            "datasetFiles.1",
            "too_large",
            2_010,
        ),
        ([("datasetFiles", 1_600)] * 9, "datasetFiles", "total_too_large", 3_000),
        (
            [("annotatorAttachments", 5), ("reviewerAttachments", 50_000)],
            "reviewerAttachments.0",
            "too_large",
            1_005,
        ),
        ([("reviewEvidence", 50_000)], "reviewEvidence.0", "too_large", 1_000),
    ],
)
async def test_reading_stops_at_the_first_chunk_over_a_limit(
    spooled: list[tempfile.SpooledTemporaryFile[bytes]],
    files: Sent,
    path: str,
    code: str,
    allowed: int,
) -> None:
    sender = Sender(files)

    with pytest.raises(TaskCreateInvalidError) as caught:
        async with multipart_form(sender.request(), Note, limits=LIMITS):
            pytest.fail("the request was read to its end")

    assert [(error.field, error.code) for error in caught.value.errors or []] == [(path, code)]
    assert allowed < sender.taken <= allowed + CHUNK
    assert spooled
    assert all(file.closed for file in spooled)


async def test_files_exactly_at_their_limits_are_read() -> None:
    files = [
        ("annotatorAttachments", 1_000),
        ("datasetFiles", 2_000),
        ("datasetFiles", 1_000),
        ("reviewEvidence", 1_000),
    ]

    sizes, sender = await _read(files)

    assert sizes == [1_000, 2_000, 1_000, 1_000]
    assert sender.taken == 5_000


async def test_the_guideline_save_answers_with_its_own_error() -> None:
    limits = FormLimits((attachment_groups(100),))
    sender = Sender([("annotatorAttachments", 5_000)])

    with pytest.raises(TaskSettingsInvalidError) as caught:
        async with guideline_form(
            sender.request(), Note, limits=limits, invalid=TaskSettingsInvalidError
        ):
            pytest.fail("the request was read to its end")

    assert [(error.field, error.code) for error in caught.value.errors or []] == [
        ("annotatorAttachments.0", "too_large")
    ]
    assert sender.taken <= 100 + CHUNK


def test_the_shipped_limits_are_the_documented_ones() -> None:
    groups = {
        name: group for group in get_task_create_request_limits().groups for name in group.names
    }

    assert groups["datasetFiles"].file_max_bytes == DATASET_FILE_MAX_BYTES == 200 * 1024 * 1024
    assert groups["datasetFiles"].max_bytes == DATASET_TOTAL_MAX_BYTES == 400 * 1024 * 1024
    for name in ("annotatorAttachments", "reviewerAttachments", "reviewEvidence"):
        assert groups[name].file_max_bytes == GUIDELINE_ATTACHMENT_MAX_BYTES
