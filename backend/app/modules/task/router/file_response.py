"""The response that sends one private file (router layer; an exception to the envelope, A1).

The guideline files and the exports share it. Whoever found the file has checked the caller;
from here on it is sent as it is, and nothing keeps a copy on the way.
"""

import urllib.parse
from collections.abc import Iterator
from typing import BinaryIO

from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.modules.task.router.common import ERROR, NO_STORE

__all__ = ["FILE_RESPONSES", "PrivateFileResponse"]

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


class PrivateFileResponse(StreamingResponse):
    """Streams an open file in blocks and closes it whatever happens, a lost client included.

    Args:
        stream: The open file, at its beginning.
        file_name: The name the browser gives it.
        media_type: What the browser is told it is.
        byte_size: Its size; a client that gets less knows that something is missing.
        block_size: How many bytes are read at a time.
        inline: Whether the browser may show it inside a page; otherwise it is a download.
    """

    def __init__(
        self,
        stream: BinaryIO,
        *,
        file_name: str,
        media_type: str,
        byte_size: int,
        block_size: int,
        inline: bool = False,
    ) -> None:
        self._stream = stream

        def chunks() -> Iterator[bytes]:
            while chunk := stream.read(block_size):
                yield chunk

        shown = "inline" if inline else "attachment"
        quoted = urllib.parse.quote(file_name, safe="")
        super().__init__(
            chunks(),
            media_type=media_type,
            headers={
                "Content-Disposition": f"{shown}; filename*=UTF-8''{quoted}",
                "Content-Length": str(byte_size),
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
