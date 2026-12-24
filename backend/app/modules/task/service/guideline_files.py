"""Opening a stored guideline attachment (spec 03-03 §標記說明, 04-02 §右欄; design D1, D7).

Shared by the download in a task's details and the file an annotator reads in the workspace. It
does not check who asks, nor which group or version the attachment is of: the caller has found it
in what this person may read. A file the storage does not hold is not found, like an attachment
that never was, and leaves one line in the log so that an operator learns of it; a storage that
cannot be read is a fault of the server.
"""

import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, BinaryIO

from anyio import to_thread

from app.core.errors import NotFoundError
from app.core.upload_storage import UploadNotFoundError, UploadStorage
from app.modules.task.guideline_attachments import guideline_scope

__all__ = ["GuidelineAttachmentFile", "GuidelineFileOpener"]

_log = logging.getLogger(__name__)


@dataclass(frozen=True)
class GuidelineAttachmentFile:
    """One attachment opened to be sent.

    Attributes:
        stream: The open file; whoever sends it closes it.
        file_name: The original file name.
        media_type: The stored media type.
        byte_size: Its size in bytes.
    """

    stream: BinaryIO = field(repr=False)
    file_name: str = field(repr=False)
    media_type: str
    byte_size: int


class GuidelineFileOpener:
    """Opens attachments a caller has already been found to be allowed to read.

    Args:
        storage: The private upload storage of the attachments.
    """

    def __init__(self, storage: UploadStorage) -> None:
        self._storage = storage

    async def open(
        self, task_id: uuid.UUID, version_id: uuid.UUID, index: int, asset: Mapping[str, Any]
    ) -> GuidelineAttachmentFile:
        """Open one attachment.

        Args:
            task_id: The task it belongs to.
            version_id: The guideline version, for the log.
            index: Its place in its group, for the log.
            asset: What the version keeps of it: object key, file name, media type and size.

        Raises:
            NotFoundError: The storage does not hold the file.
            UploadStorageError: The storage failed to open it.
        """
        try:
            stream = await to_thread.run_sync(
                self._storage.open, guideline_scope(task_id), str(asset["object_key"])
            )
        except UploadNotFoundError:
            _log.warning(
                "guideline file missing from the storage: task=%s guidelineVersion=%s index=%s",
                task_id,
                version_id,
                index,
            )
            raise NotFoundError from None
        return GuidelineAttachmentFile(
            stream=stream,
            file_name=str(asset["filename"]),
            media_type=str(asset["media_type"]),
            byte_size=int(asset["byte_size"]),
        )
