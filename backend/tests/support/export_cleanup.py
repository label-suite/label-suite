"""Stored export files that are old, unfinished or cannot be deleted (export-files group 7)."""

import io
import os
import uuid
from datetime import timedelta
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage
from app.modules.task.export_files import EXPORT_NAMESPACE
from tests.support.task_exports import record

__all__ = ["CountingTimer", "age", "batch_of", "leave_batch", "lock", "move_away", "unlock"]

_ANYTHING = UploadPolicy(64, {".json": "application/json"}, lambda _stream, _type: True)


def age(directory: Path, hours: int) -> None:
    """Make a batch look as if it was last changed so long ago."""
    moment = (utc_now() - timedelta(hours=hours)).timestamp()
    for entry in (*sorted(directory.rglob("*"), reverse=True), directory):
        os.utime(entry, (moment, moment))


def leave_batch(
    root: Path,
    owner: uuid.UUID,
    hours: int,
    *,
    published: bool = True,
    namespace: str = EXPORT_NAMESPACE,
) -> Path:
    """Store a batch that no record refers to; return its directory."""
    batch = UploadStorage(root).begin(UploadScope(namespace, owner.hex))
    key = batch.stage(io.BytesIO(b"CANARY-content"), "left.json", _ANYTHING).object_key
    if published:
        batch.publish()
    directory = root / namespace / owner.hex / key.partition("-")[0]
    age(directory, hours)
    return directory


async def batch_of(db: AsyncSession, root: Path, export_id: uuid.UUID) -> Path:
    """Return the directory of the batch an export refers to."""
    row = await record(db, export_id)
    batch = str(row["artifact_ref"]).partition("-")[0]
    return root / EXPORT_NAMESPACE / uuid.UUID(str(row["task_id"])).hex / batch


def _set_mode(directory: Path, mode: int) -> None:
    for each in (directory, *(entry for entry in directory.iterdir() if entry.is_dir())):
        each.chmod(mode)


def lock(directory: Path) -> None:
    """Let nothing be deleted in a batch, neither its file nor a directory."""
    _set_mode(directory, 0o500)


def unlock(directory: Path) -> None:
    """Let the batch be deleted again."""
    _set_mode(directory, 0o700)


def move_away(root: Path) -> Path:
    """Take the whole storage away, as a volume that is not mounted; return where it is."""
    return root.rename(root.with_name("moved"))


class CountingTimer:
    """A monotonic clock that goes on by a second whenever it is read."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        """Return the seconds so far, one more than the last time."""
        self.now += 1.0
        return self.now
