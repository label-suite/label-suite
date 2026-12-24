"""The response that sends a guideline file (router layer; an exception to the envelope, A1)."""

import urllib.parse
from collections.abc import Iterator

from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.modules.task.router.common import ERROR, NO_STORE
from app.modules.task.service import GuidelineAttachmentFile

__all__ = ["FILE_RESPONSES", "GuidelineFileResponse"]

_HEADERS = ("Content-Disposition", "Content-Length", "Cache-Control", "X-Content-Type-Options")

FILE_RESPONSES: dict[int | str, dict[str, object]] = {
    200: {
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        "headers": {key: {"schema": {"type": "string"}} for key in _HEADERS},
    },
    401: ERROR,
    403: ERROR,
    404: ERROR,
    500: ERROR,
}
"""The ``responses`` of an operation that sends one file."""


class GuidelineFileResponse(StreamingResponse):
    """Streams an open file in blocks and closes it whatever happens, a lost client included.

    Args:
        file: The open file and how to describe it.
        inline: Whether the browser may show it inside a page; otherwise it is a download.
    """

    def __init__(self, file: GuidelineAttachmentFile, *, inline: bool) -> None:
        self._stream = file.stream

        def chunks() -> Iterator[bytes]:
            while chunk := file.stream.read(64 * 1024):
                yield chunk

        shown = "inline" if inline else "attachment"
        quoted = urllib.parse.quote(file.file_name, safe="")
        super().__init__(
            chunks(),
            media_type=file.media_type,
            headers={
                "Content-Disposition": f"{shown}; filename*=UTF-8''{quoted}",
                "Content-Length": str(file.byte_size),
                "Cache-Control": NO_STORE,
                "X-Content-Type-Options": "nosniff",
            },
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Send the file, then close it, also when the client went away."""
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._stream.close()
