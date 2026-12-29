"""What the two routes that send a guideline file share (router layer).

The response, which is an exception to the envelope (A1), and how the file is named: its place and
its version are taken as text, so that a malformed one is the same not found as one that does not
exist.
"""

import re

from fastapi import Request

from app.modules.task.router.file_response import FILE_RESPONSES, PrivateFileResponse
from app.modules.task.service import GuidelineAttachmentFile

__all__ = [
    "FILE_RESPONSES",
    "VERSION_REQUIRED",
    "GuidelineFileResponse",
    "file_place",
    "guideline_version",
]

_PLACE = re.compile(r"0|[1-9][0-9]{0,8}")
_VERSION = "guidelineId"
VERSION_REQUIRED: dict[str, object] = {
    "parameters": [
        {
            "name": _VERSION,
            "in": "query",
            "required": True,
            "description": "The version the workspace was opened with.",
            "schema": {"type": "string"},
        }
    ]
}
"""Documented as required but read by the route itself: a declared parameter that is missing would
be a ``422``, and here it has to be the same not found as every other version."""


def file_place(index: str) -> int | None:
    """Return the place a path names, or ``None`` when it is none."""
    return int(index) if _PLACE.fullmatch(index) else None


def guideline_version(request: Request) -> str | None:
    """Return the version a request names, as it came."""
    return request.query_params.get(_VERSION)


class GuidelineFileResponse(PrivateFileResponse):
    """Sends an open attachment.

    Args:
        file: The open file and how to describe it.
        inline: Whether the browser may show it inside a page; otherwise it is a download.
    """

    def __init__(self, file: GuidelineAttachmentFile, *, inline: bool) -> None:
        super().__init__(
            file.stream,
            file_name=file.file_name,
            media_type=file.media_type,
            byte_size=file.byte_size,
            block_size=64 * 1024,
            inline=inline,
        )
