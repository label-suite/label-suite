"""Sending a private file in blocks and closing it whatever happens (export-files 6.1)."""

import io
from collections.abc import MutableMapping
from typing import Any

import pytest
from starlette.requests import ClientDisconnect

from app.modules.task.router.file_response import PrivateFileResponse

BODY = bytes(range(256)) * 10


class Watched(io.BytesIO):
    """A file that remembers how much was read at a time."""

    def __init__(self, content: bytes, fail_after: int | None = None) -> None:
        super().__init__(content)
        self.sizes: list[int] = []
        self._fail_after = fail_after

    def read(self, size: int | None = -1, /) -> bytes:
        self.sizes.append(-1 if size is None else size)
        if self._fail_after is not None and len(self.sizes) > self._fail_after:
            raise OSError("CANARY-disk")
        return super().read(size)


def _response(stream: io.BytesIO, **changes: Any) -> PrivateFileResponse:
    values: dict[str, Any] = {
        "file_name": "T-001-json.json",
        "media_type": "application/octet-stream",
        "byte_size": len(BODY),
        "block_size": 1_000,
    }
    return PrivateFileResponse(stream, **(values | changes))


async def _send(
    response: PrivateFileResponse, *, lost_at: str | None = None, version: str = "2.4"
) -> list[MutableMapping[str, Any]]:
    """Run the response as a server does; the client goes away at a message of ``lost_at``."""
    sent: list[MutableMapping[str, Any]] = []

    async def receive() -> MutableMapping[str, Any]:
        return {"type": "http.disconnect"}

    async def send(message: MutableMapping[str, Any]) -> None:
        sent.append(message)
        if message["type"] == lost_at:
            raise OSError

    scope = {"type": "http", "asgi": {"spec_version": version}}
    await response(scope, receive, send)
    return sent


async def test_the_headers_say_what_the_file_is() -> None:
    """Scenario: 下載的標頭."""
    headers = _response(io.BytesIO(BODY)).headers

    assert headers["Content-Type"] == "application/octet-stream"
    assert headers["Content-Disposition"] == "attachment; filename*=UTF-8''T-001-json.json"
    assert headers["Content-Length"] == str(len(BODY))
    assert headers["Cache-Control"] == "private, no-store"
    assert headers["X-Content-Type-Options"] == "nosniff"


async def test_a_file_may_be_shown_inside_a_page_and_its_name_is_quoted() -> None:
    headers = _response(io.BytesIO(BODY), inline=True, file_name='說明 "1".pdf').headers

    assert headers["Content-Disposition"] == (
        "inline; filename*=UTF-8''%E8%AA%AA%E6%98%8E%20%221%22.pdf"
    )


async def test_the_file_is_sent_in_blocks_and_closed() -> None:
    stream = Watched(BODY)

    sent = await _send(_response(stream))

    assert b"".join(message.get("body", b"") for message in sent) == BODY
    assert stream.sizes == [1_000] * 4
    assert stream.closed


async def test_the_file_is_closed_when_reading_fails() -> None:
    stream = Watched(BODY, fail_after=1)

    with pytest.raises((OSError, ClientDisconnect)):
        await _send(_response(stream))

    assert stream.closed


@pytest.mark.parametrize("version", ["2.4", "2.0"])
@pytest.mark.parametrize("lost_at", ["http.response.start", "http.response.body"])
async def test_the_file_is_closed_when_the_client_goes_away(version: str, lost_at: str) -> None:
    stream = Watched(BODY)

    try:
        await _send(_response(stream), lost_at=lost_at, version=version)
    except (ClientDisconnect, ExceptionGroup, OSError):
        pass

    assert stream.closed
