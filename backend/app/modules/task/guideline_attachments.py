"""The upload policy and storage scope of task guideline attachments (spec 03-02 §標記說明).

A guideline attachment is a PDF, PNG, JPEG, WebP or Markdown file, told by its extension
(any case) and confirmed by its content: a PDF starts with ``%PDF-``, an image carries the
signature of its format, and Markdown is UTF-8 text without a NUL byte. An empty file is
never accepted (clarification Q12). The check reads the stream in bounded chunks only, as
``UploadPolicy.validate_content`` requires; it does not parse a whole image or PDF. So what a
file is served as comes from a list of the five types alone (``served_media_type``), and only a
PDF may be shown inside a page (``may_be_inline``), which the browser's own viewer keeps apart.
A task's details never do that: there every attachment is a download.
"""

import codecs
import uuid
from collections.abc import Mapping
from typing import BinaryIO, Literal

from app.core.upload_storage import UploadPolicy, UploadScope, UploadValidationError
from app.modules.task.creation_options import GUIDELINE_ATTACHMENT_MAX_BYTES

__all__ = [
    "GUIDELINE_ATTACHMENT_EXTENSIONS",
    "GUIDELINE_ATTACHMENT_POLICY",
    "GUIDELINE_SCOPE_NAMESPACE",
    "ServedMediaType",
    "guideline_scope",
    "may_be_inline",
    "served_media_type",
    "upload_problem_code",
]

GUIDELINE_SCOPE_NAMESPACE = "task-guideline"
"""The upload-storage namespace of guideline attachments; one owner key per task."""

_MEDIA_TYPES: Mapping[str, str] = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
}

GUIDELINE_ATTACHMENT_EXTENSIONS = frozenset(_MEDIA_TYPES)
"""The lower-case extensions a guideline attachment may have."""

ServedMediaType = Literal[
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/markdown",
    "application/octet-stream",
]
"""What an annotator's browser is told a file is; the last one stands for every other type."""

_SERVED: Mapping[str, ServedMediaType] = {
    "application/pdf": "application/pdf",
    "image/png": "image/png",
    "image/jpeg": "image/jpeg",
    "image/webp": "image/webp",
    "text/markdown": "text/markdown",
}
_INLINE = frozenset({"application/pdf"})
"""What may be shown inside a page: what is allowed, not what is known to be dangerous."""

_CHUNK = 64 * 1024
_SIGNATURES: Mapping[str, tuple[bytes, ...]] = {
    "application/pdf": (b"%PDF-",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/jpeg": (b"\xff\xd8\xff",),
}


def _is_webp(stream: BinaryIO) -> bool:
    head = stream.read(12)
    return len(head) == 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"


def _is_markdown(stream: BinaryIO) -> bool:
    """Whether the whole stream is UTF-8 text without NUL, read in bounded chunks."""
    decoder = codecs.getincrementaldecoder("utf-8")()
    read = 0
    while chunk := stream.read(_CHUNK):
        read += len(chunk)
        if b"\x00" in chunk:
            return False
        try:
            decoder.decode(chunk)
        except UnicodeDecodeError:
            return False
    try:
        decoder.decode(b"", final=True)
    except UnicodeDecodeError:
        return False
    return read > 0


def _validate_content(stream: BinaryIO, media_type: str) -> bool:
    """Return whether the content matches ``media_type``; the stream starts at 0."""
    if media_type == "text/markdown":
        return _is_markdown(stream)
    if media_type == "image/webp":
        return _is_webp(stream)
    signatures = _SIGNATURES.get(media_type, ())
    longest = max((len(signature) for signature in signatures), default=0)
    head = stream.read(longest)
    return any(head.startswith(signature) for signature in signatures)


GUIDELINE_ATTACHMENT_POLICY = UploadPolicy(
    max_bytes=GUIDELINE_ATTACHMENT_MAX_BYTES,
    media_types_by_extension=_MEDIA_TYPES,
    validate_content=_validate_content,
)
"""Seven extensions, at most ``GUIDELINE_ATTACHMENT_MAX_BYTES`` each, checked by content."""


def guideline_scope(task_id: uuid.UUID) -> UploadScope:
    """Return the upload-storage scope of one task's guideline attachments.

    Args:
        task_id: The task the attachments belong to; the caller has authorized it.

    Returns:
        The scope ``task-guideline`` / the task ID's hex digits.
    """
    return UploadScope(GUIDELINE_SCOPE_NAMESPACE, task_id.hex)


def upload_problem_code(error: UploadValidationError) -> Literal["unsupported_format", "too_large"]:
    """Return the create problem code of an attachment the storage refused.

    Args:
        error: What ``UploadBatch.stage`` raised for one attachment.

    Returns:
        ``too_large`` when the file is over the byte limit, otherwise
        ``unsupported_format`` (an extension outside the policy or content that does not
        match it).
    """
    return "too_large" if error.reason == "file_too_large" else "unsupported_format"


def served_media_type(stored: str) -> ServedMediaType:
    """Return what a file is served as: its stored type when it is one of the five.

    Args:
        stored: The media type kept with the attachment.
    """
    return _SERVED.get(stored, "application/octet-stream")


def may_be_inline(media_type: str) -> bool:
    """Return whether a file of this type may be shown inside a page instead of downloaded."""
    return media_type in _INLINE
