"""The response that sends a guideline file (router layer; an exception to the envelope, A1)."""

from app.modules.task.router.file_response import FILE_RESPONSES, PrivateFileResponse
from app.modules.task.service import GuidelineAttachmentFile

__all__ = ["FILE_RESPONSES", "GuidelineFileResponse"]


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
