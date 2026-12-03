"""Pure input checks for the upload store."""

from pathlib import Path
from typing import BinaryIO

import pytest

from app.core.upload_storage import (
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
    validate_upload_filename,
)


def _valid(content: BinaryIO, media_type: str) -> bool:
    del content, media_type
    return True


@pytest.mark.parametrize(
    "filename", ["", " ", ".", "..", "a/b.json", r"a\b.json", "D:x", "a\0b", "a\nb"]
)
def test_rejects_unsafe_upload_names(filename: str) -> None:
    with pytest.raises(UploadValidationError, match="invalid_filename"):
        validate_upload_filename(filename)


def test_preserves_a_valid_filename_as_metadata() -> None:
    assert validate_upload_filename("研究 結果.JSON") == "研究 結果.JSON"


@pytest.mark.parametrize(
    "segment",
    [
        "",
        ".",
        "..",
        "OWNER",
        "owner.",
        "owner ",
        r"one\two",
        "one/two",
        "C:one",
        "con",
        "lpt1",
        "ｏｗｎｅｒ",
        "a" * 65,
    ],
)
def test_scope_accepts_only_unambiguous_path_segments(segment: str) -> None:
    with pytest.raises(UploadValidationError, match="invalid_scope"):
        UploadScope("account", segment)
    with pytest.raises(UploadValidationError, match="invalid_scope"):
        UploadScope(segment, "owner")


@pytest.mark.parametrize("maximum", [0, -1, True])
def test_policy_rejects_nonpositive_and_boolean_limits(maximum: int) -> None:
    with pytest.raises(UploadValidationError, match="invalid_policy"):
        UploadPolicy(maximum, {".json": "application/json"}, _valid)


@pytest.mark.parametrize("formats", [{}, {"json": "application/json"}, {".json": "invalid"}])
def test_policy_rejects_ambiguous_formats(formats: dict[str, str]) -> None:
    with pytest.raises(UploadValidationError, match="invalid_policy"):
        UploadPolicy(100, formats, _valid)


def test_policy_keeps_an_independent_copy_of_configured_formats() -> None:
    formats = {".json": "application/json"}
    policy = UploadPolicy(100, formats, _valid)
    formats.clear()
    assert dict(policy.media_types_by_extension) == {".json": "application/json"}


@pytest.mark.parametrize(
    "object_key",
    ["", "not-an-object", "A" * 32 + "-" + "b" * 32, "a" * 32 + "/" + "b" * 32],
)
def test_delete_rejects_noncanonical_object_keys(object_key: str, tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")

    with pytest.raises(UploadStorageError, match="delete_failed"):
        storage.delete(UploadScope("account", "owner"), object_key)
