"""Unit tests for the guideline attachment policy (spec task-creation "附件逐檔檢查",
"平台端擋下不合規則的附件", "接受的附件格式"; clarification Q12).

The policy is staged through a real ``UploadStorage`` under ``tmp_path``: the extension
(any case) picks the type and the content must match it. A refusal maps to the create
problem code the endpoint reports.
"""

import io
import uuid
from pathlib import Path

import pytest

from app.core.upload_storage import UploadBatch, UploadStorage, UploadValidationError
from app.modules.task.guideline_attachments import (
    GUIDELINE_ATTACHMENT_EXTENSIONS,
    GUIDELINE_ATTACHMENT_POLICY,
    guideline_scope,
    may_be_inline,
    served_media_type,
    upload_problem_code,
)
from tests.support.avatars import JPEG, WEBP, png
from tests.support.task_create import MARKDOWN, PDF

MEDIA_TYPES = ("application/pdf", "image/png", "image/jpeg", "image/webp", "text/markdown")


@pytest.fixture
def batch(tmp_path: Path) -> UploadBatch:
    return UploadStorage(tmp_path / "uploads").begin(guideline_scope(uuid.uuid4()))


def _stage(batch: UploadBatch, name: str, content: bytes) -> str:
    return batch.stage(io.BytesIO(content), name, GUIDELINE_ATTACHMENT_POLICY).media_type


@pytest.mark.parametrize(
    ("name", "content", "media_type"),
    [
        ("guide.pdf", PDF, "application/pdf"),
        ("guide.PNG", png(), "image/png"),
        ("guide.jpg", JPEG, "image/jpeg"),
        ("guide.JPEG", JPEG, "image/jpeg"),
        ("guide.webp", WEBP, "image/webp"),
        ("guide.md", MARKDOWN, "text/markdown"),
        ("guide.Markdown", MARKDOWN, "text/markdown"),
    ],
)
def test_the_seven_extensions_in_any_case_are_accepted(
    batch: UploadBatch, name: str, content: bytes, media_type: str
) -> None:
    """Scenario: 接受的附件格式 (policy half)."""
    assert _stage(batch, name, content) == media_type


def test_the_policy_lists_exactly_seven_extensions() -> None:
    assert GUIDELINE_ATTACHMENT_EXTENSIONS == {
        ".pdf",
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".md",
        ".markdown",
    }
    assert GUIDELINE_ATTACHMENT_POLICY.max_bytes == 20_971_520


@pytest.mark.parametrize(
    ("name", "content"),
    [
        ("animation.gif", b"GIF89a\x01\x00\x01\x00"),
        ("notes.docx", b"PK\x03\x04"),
        ("guide.pdf", b"not a pdf at all"),
        ("photo.png", JPEG),
        ("photo.webp", png()),
        ("empty.md", b""),
        ("binary.md", b"text\x00with a nul"),
        ("latin.md", b"caf\xe9"),
    ],
)
def test_a_wrong_type_or_content_is_unsupported_format(
    batch: UploadBatch, name: str, content: bytes
) -> None:
    """Scenario: 平台端擋下不合規則的附件 (format and content)."""
    with pytest.raises(UploadValidationError) as raised:
        _stage(batch, name, content)

    assert upload_problem_code(raised.value) == "unsupported_format"


def test_one_byte_over_the_limit_is_too_large(batch: UploadBatch) -> None:
    """Scenario: 平台端擋下不合規則的附件 (20,971,521 bytes)."""
    content = png(size=20_971_521)

    with pytest.raises(UploadValidationError) as raised:
        _stage(batch, "large.png", content)

    assert upload_problem_code(raised.value) == "too_large"


def test_exactly_the_limit_is_accepted(batch: UploadBatch) -> None:
    assert _stage(batch, "limit.png", png(size=20_971_520)) == "image/png"


def test_the_scope_is_the_task_guideline_namespace_of_the_task() -> None:
    task_id = uuid.uuid4()

    scope = guideline_scope(task_id)

    assert (scope.namespace, scope.owner_key) == ("task-guideline", task_id.hex)


@pytest.mark.parametrize("media_type", MEDIA_TYPES)
def test_a_known_type_is_served_as_it_is_stored(media_type: str) -> None:
    assert served_media_type(media_type) == media_type


@pytest.mark.parametrize(
    "stored", ["text/html", "image/svg+xml", "Application/PDF", "application/pdf ", ""]
)
def test_any_other_type_is_served_as_plain_bytes(stored: str) -> None:
    """Scenario: 不認得的類型."""
    assert served_media_type(stored) == "application/octet-stream"


def test_only_a_pdf_may_be_shown_in_the_page() -> None:
    """A list of what may, so that a type that is accepted later is not shown by itself."""
    asked = {*MEDIA_TYPES, "application/octet-stream", "text/html", "image/svg+xml"}

    assert {each for each in asked if may_be_inline(each)} == {"application/pdf"}
