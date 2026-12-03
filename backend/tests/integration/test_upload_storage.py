"""Test the shared upload store against a private, real filesystem."""

import os
import shutil
import stat
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from typing import BinaryIO, cast

import pytest

from app.core.upload_storage import (
    StoredUpload,
    UploadDeleteOutcome,
    UploadNotFoundError,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)

pytestmark = pytest.mark.integration
SCOPE = UploadScope("account", "owner-1")
OTHER = UploadScope("account", "owner-2")
CONTENT = b'{"label":"synthetic"}'
CHUNK = 64 * 1024


def _valid(content: BinaryIO, media_type: str) -> bool:
    return media_type == "application/json" and content.read(1) == b"{"


def _policy(maximum: int = CHUNK) -> UploadPolicy:
    return UploadPolicy(maximum, {".json": "application/json"}, _valid)


def _source(content: bytes) -> BinaryIO:
    return cast(BinaryIO, BytesIO(content))


def _read(storage: UploadStorage, reference: StoredUpload, scope: UploadScope = SCOPE) -> bytes:
    with storage.open(scope, reference.object_key) as stream:
        return stream.read()


def _save(
    storage: UploadStorage, content: bytes = CONTENT, scope: UploadScope = SCOPE
) -> StoredUpload:
    batch = storage.begin(scope)
    upload = batch.stage(_source(content), "synthetic.json", _policy())
    batch.publish()
    batch.retain()
    return upload


def test_each_invalid_file_is_refused_without_losing_a_valid_file(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    batch = storage.begin(SCOPE)
    valid = batch.stage(_source(CONTENT), "研究 結果.JSON", _policy())
    cases = [
        ("private/test.json", CONTENT, "invalid_filename"),
        ("secret.exe", CONTENT, "unsupported_media_type"),
        ("secret.json", b"not the accepted content", "unsupported_media_type"),
        ("huge.json", CONTENT, "file_too_large"),
    ]
    for filename, contents, reason in cases:
        with pytest.raises(UploadValidationError, match=reason) as failure:
            batch.stage(
                _source(contents), filename, _policy(1 if reason == "file_too_large" else CHUNK)
            )
        assert filename not in str(failure.value)
        assert str(tmp_path) not in str(failure.value)
    with pytest.raises(UploadNotFoundError) as hidden:
        _read(storage, valid)
    batch.publish()
    batch.retain()
    assert _read(storage, valid) == CONTENT
    assert (valid.filename, valid.media_type, valid.byte_size) == (
        "研究 結果.JSON",
        "application/json",
        len(CONTENT),
    )
    assert len([path for path in (tmp_path / "uploads").rglob("*") if path.is_file()]) == 1
    with pytest.raises(UploadNotFoundError) as wrong_owner:
        _read(storage, valid, OTHER)
    with pytest.raises(UploadNotFoundError) as unknown:
        storage.open(SCOPE, "0" * 32 + "-" + "0" * 32)
    assert str(hidden.value) == str(wrong_owner.value) == str(unknown.value)


class _SyntheticFile:
    """Generate small chunks without retaining the complete input in memory."""

    def __init__(self, length: int) -> None:
        self.remaining = length
        self.requests: list[int] = []

    def read(self, length: int = -1) -> bytes:
        assert 0 < length <= CHUNK
        self.requests.append(length)
        size = min(length, self.remaining)
        self.remaining -= size
        return b"{" * size


def test_large_inputs_are_read_in_bounded_chunks_and_stop_at_the_limit(tmp_path: Path) -> None:
    limit = 200 * 1024 * 1024
    exact = _SyntheticFile(limit)
    excess = _SyntheticFile(limit + CHUNK)
    storage = UploadStorage(tmp_path / "uploads")
    batch = storage.begin(SCOPE)
    accepted = batch.stage(cast(BinaryIO, exact), "exact.json", _policy(limit))
    with pytest.raises(UploadValidationError, match="file_too_large"):
        batch.stage(cast(BinaryIO, excess), "excess.json", _policy(limit))
    assert exact.remaining == 0
    assert excess.remaining == CHUNK - 1
    assert max(exact.requests + excess.requests) == CHUNK
    assert accepted.byte_size == limit
    batch.rollback()


def test_validation_sees_the_exact_bytes_that_later_get_read(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    observed = bytearray()
    input_bytes = CONTENT * (CHUNK // len(CONTENT) + 1)

    def verify(stream: BinaryIO, media_type: str) -> bool:
        assert media_type == "application/json"
        assert not stream.writable()
        with pytest.raises(OSError):
            stream.write(b"altered")
        while chunk := stream.read(CHUNK):
            observed.extend(chunk)
        return True

    batch = storage.begin(SCOPE)
    upload = batch.stage(
        _source(input_bytes),
        "checked.json",
        UploadPolicy(len(input_bytes), {".json": "application/json"}, verify),
    )
    batch.publish()
    batch.retain()
    assert bytes(observed) == _read(storage, upload) == input_bytes


@pytest.mark.parametrize("operation", ["read", "readline", "readall", "readlines"])
def test_content_validator_cannot_request_unbounded_input(tmp_path: Path, operation: str) -> None:
    def unbounded(stream: BinaryIO, media_type: str) -> bool:
        del media_type
        getattr(stream, operation)()
        return True

    batch = UploadStorage(tmp_path / "uploads").begin(SCOPE)
    with pytest.raises(UploadStorageError, match="validation_failed") as rejected:
        batch.stage(
            _source(CONTENT),
            "private.json",
            UploadPolicy(CHUNK, {".json": "application/json"}, unbounded),
        )
    assert rejected.value.__suppress_context__
    assert not [path for path in tmp_path.rglob("*") if path.is_file()]


def test_concurrent_batches_and_identical_names_get_independent_references(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")

    def contribute(index: int) -> tuple[StoredUpload, StoredUpload]:
        batch = storage.begin(SCOPE)
        payload = b"{" + str(index).encode()
        first = batch.stage(_source(payload), "same.json", _policy())
        second = batch.stage(_source(payload), "same.json", _policy())
        batch.publish()
        batch.retain()
        return first, second

    with ThreadPoolExecutor(4) as executor:
        results = list(executor.map(contribute, range(10)))
    assert len({upload.object_key for pair in results for upload in pair}) == 20
    for position, pair in enumerate(results):
        for upload in pair:
            assert upload.filename == "same.json"
            assert _read(storage, upload) == b"{" + str(position).encode()


@pytest.mark.parametrize("damage", ["occupied destination", "changed bytes"])
def test_publish_refuses_changes_and_preserves_the_existing_batch(
    tmp_path: Path, damage: str
) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    existing = _save(storage)
    batch = storage.begin(SCOPE)
    candidate = batch.stage(_source(CONTENT), "candidate.json", _policy())
    staged = next(root.rglob(".staged"))
    if damage == "occupied destination":
        (staged.parent / "objects").mkdir(mode=0o700)
    else:
        next(staged.iterdir()).write_bytes(b"{missing validated contents}")

    with pytest.raises(UploadStorageError, match="publish_failed") as rejected:
        batch.publish()
    assert str(tmp_path) not in str(rejected.value)
    assert staged.is_dir()
    with pytest.raises(UploadNotFoundError, match="upload_not_found"):
        storage.open(SCOPE, candidate.object_key)
    batch.rollback()
    assert _read(storage, existing) == CONTENT


def test_compensation_only_removes_the_rejected_batch_and_can_repeat(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    prior = _save(storage)
    batch = storage.begin(SCOPE)
    first = batch.stage(_source(b"{1}"), "one.json", _policy())
    second = batch.stage(_source(b"{2}"), "two.json", _policy())
    batch.publish()
    batch.rollback()
    batch.rollback()
    assert _read(storage, prior) == CONTENT
    for rejected in (first, second):
        with pytest.raises(UploadNotFoundError):
            _read(storage, rejected)
    replacement = _save(storage, b"{3}")
    assert _read(storage, replacement) == b"{3}"
    assert _read(storage, prior) == CONTENT


def test_a_published_batch_remains_while_commit_is_unknown_and_after_success(
    tmp_path: Path,
) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    batch = storage.begin(SCOPE)
    reference = batch.stage(_source(CONTENT), "synthetic.json", _policy())
    batch.publish()
    assert any(path.read_bytes() == CONTENT for path in root.rglob("*") if path.is_file())
    batch.retain()
    batch.retain()
    batch.rollback()
    assert _read(UploadStorage(root), reference) == CONTENT


def test_rollback_failure_can_be_retried_without_deleting_a_different_batch(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    kept = _save(storage)
    batch = storage.begin(SCOPE)
    candidate = batch.stage(_source(b"{2}"), "confidential.json", _policy())
    batch.publish()
    original = shutil.rmtree

    def storage_offline(path: Path) -> None:
        del path
        raise OSError(f"private failure at {tmp_path}/confidential.json")

    monkeypatch.setattr(shutil, "rmtree", storage_offline)
    with pytest.raises(UploadStorageError, match="rollback_failed") as error:
        batch.rollback()
    assert str(tmp_path) not in str(error.value)
    assert error.value.__suppress_context__
    monkeypatch.setattr(shutil, "rmtree", original)
    batch.rollback()
    batch.rollback()
    assert _read(storage, kept) == CONTENT
    with pytest.raises(UploadNotFoundError):
        _read(storage, candidate)


def test_failed_source_and_validator_are_reported_without_private_diagnostics(
    tmp_path: Path,
) -> None:
    class FailedSource:
        def read(self, size: int) -> bytes:
            del size
            raise OSError(f"sensitive name and path: {tmp_path}/restricted.json")

    def broken_validator(stream: BinaryIO, media_type: str) -> bool:
        del stream, media_type
        raise RuntimeError(f"private data: {CONTENT!r}")

    storage = UploadStorage(tmp_path / "uploads")
    batch = storage.begin(SCOPE)
    upload = batch.stage(_source(CONTENT), "keep.json", _policy())
    with pytest.raises(UploadStorageError, match="stage_failed") as failed_read:
        batch.stage(cast(BinaryIO, FailedSource()), "restricted.json", _policy())
    with pytest.raises(UploadStorageError, match="validation_failed") as failed_validation:
        batch.stage(
            _source(CONTENT),
            "restricted.json",
            UploadPolicy(CHUNK, {".json": "application/json"}, broken_validator),
        )
    for error in (failed_read.value, failed_validation.value):
        assert error.__suppress_context__
        assert str(tmp_path) not in str(error)
        assert "restricted" not in str(error)
    batch.publish()
    batch.retain()
    assert _read(storage, upload) == CONTENT


@pytest.mark.parametrize("part", ["root", "namespace", "owner", "batch", "published", "file"])
def test_symbolic_links_are_refused_at_every_lookup_level(tmp_path: Path, part: str) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    upload = _save(storage)
    original = next(path for path in root.rglob("*") if path.is_file())
    levels = {
        "file": original,
        "published": original.parent,
        "batch": original.parents[1],
        "owner": original.parents[2],
        "namespace": original.parents[3],
        "root": root,
    }
    target = levels[part]
    relocated = target.with_name(target.name + "-original")
    target.rename(relocated)
    try:
        target.symlink_to(relocated, target_is_directory=part != "file")
    except OSError:
        pytest.skip("this host cannot create a symbolic link")
    with pytest.raises(UploadNotFoundError, match="upload_not_found"):
        _read(storage, upload)
    assert (
        relocated.read_bytes()
        if part == "file"
        else next(path for path in relocated.rglob("*") if path.is_file()).read_bytes()
    ) == CONTENT


def test_a_direct_link_in_one_scope_cannot_expose_another_batch(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    intended = _save(storage, b"{1}")
    other = _save(storage, b"{2}", OTHER)
    root = tmp_path / "uploads" / "account"
    current = next(path for path in (root / SCOPE.owner_key).rglob("*") if path.is_file())
    external = next(path for path in (root / OTHER.owner_key).rglob("*") if path.is_file())
    current.unlink()
    try:
        current.symlink_to(external)
    except OSError:
        pytest.skip("this host cannot create a symbolic link")
    with pytest.raises(UploadNotFoundError):
        _read(storage, intended)
    assert _read(storage, other, OTHER) == b"{2}"


def test_scope_and_reference_aliases_never_read_or_write(tmp_path: Path) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    saved = _save(storage)
    for alias in (
        saved.object_key.upper(),
        saved.object_key + " ",
        saved.object_key + ".",
        saved.object_key.replace("-", "/"),
        "con",
        "",
    ):
        with pytest.raises(UploadNotFoundError, match="upload_not_found"):
            storage.open(SCOPE, alias)
    assert _read(storage, saved) == CONTENT


@pytest.mark.skipif(os.name != "posix", reason="POSIX permission bits only")
def test_created_directories_and_objects_have_private_permissions(tmp_path: Path) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    upload = _save(storage)
    for entry in [root, *root.rglob("*")]:
        assert stat.S_IMODE(entry.stat().st_mode) == (0o700 if entry.is_dir() else 0o600)
    assert _read(storage, upload) == CONTENT


def test_delete_removes_only_the_exact_object_and_is_idempotent(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    target = _save(storage, b"{target}")
    same_scope = _save(storage, b"{same}")
    other_scope = _save(storage, b"{other}", OTHER)

    assert storage.delete(SCOPE, target.object_key) is UploadDeleteOutcome.DELETED
    assert storage.delete(SCOPE, target.object_key) is UploadDeleteOutcome.NOT_FOUND

    with pytest.raises(UploadNotFoundError):
        storage.open(SCOPE, target.object_key)
    assert _read(storage, same_scope) == b"{same}"
    assert _read(storage, other_scope, OTHER) == b"{other}"


def test_delete_returns_not_found_when_the_file_is_already_missing(tmp_path: Path) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    target = _save(storage)
    path = next(
        path
        for path in (tmp_path / "uploads" / SCOPE.namespace / SCOPE.owner_key).rglob("*")
        if path.is_file()
    )
    path.unlink()

    assert storage.delete(SCOPE, target.object_key) is UploadDeleteOutcome.NOT_FOUND


@pytest.mark.parametrize("missing", ["root", "namespace", "owner"])
def test_delete_treats_missing_storage_boundaries_as_failures(tmp_path: Path, missing: str) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    target = _save(storage)
    boundary = {
        "root": root,
        "namespace": root / SCOPE.namespace,
        "owner": root / SCOPE.namespace / SCOPE.owner_key,
    }[missing]
    shutil.rmtree(boundary)

    with pytest.raises(UploadStorageError, match="delete_failed") as error:
        storage.delete(SCOPE, target.object_key)

    assert str(tmp_path) not in str(error.value)


@pytest.mark.parametrize("part", ["root", "namespace", "owner", "batch", "published", "file"])
def test_delete_refuses_symbolic_links_at_every_lookup_level(tmp_path: Path, part: str) -> None:
    root = tmp_path / "uploads"
    storage = UploadStorage(root)
    target = _save(storage)
    original = next(path for path in root.rglob("*") if path.is_file())
    levels = {
        "file": original,
        "published": original.parent,
        "batch": original.parents[1],
        "owner": original.parents[2],
        "namespace": original.parents[3],
        "root": root,
    }
    damaged = levels[part]
    relocated = damaged.with_name(damaged.name + "-original")
    damaged.rename(relocated)
    try:
        damaged.symlink_to(relocated, target_is_directory=part != "file")
    except OSError:
        pytest.skip("this host cannot create a symbolic link")

    with pytest.raises(UploadStorageError, match="delete_failed"):
        storage.delete(SCOPE, target.object_key)

    retained = (
        relocated.read_bytes()
        if part == "file"
        else next(path for path in relocated.rglob("*") if path.is_file()).read_bytes()
    )
    assert retained == CONTENT
