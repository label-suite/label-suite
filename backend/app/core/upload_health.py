"""Whether the private upload storage can be used at all.

``UploadStorage.open`` says of a file that is gone and of a storage that is unsafe or not mounted
the same: not found. Whoever has to tell the two apart asks here after that.
"""

import os
from pathlib import Path

from app.core.upload_paths import check_upload_directories
from app.core.upload_storage import UploadScope, UploadStorageError

__all__ = ["check_available"]


def check_available(root: Path, scope: UploadScope) -> None:
    """Return when the storage can be used; it only looks at directories and changes nothing.

    The answer is that of this moment. Mounting nothing over an empty, private root looks the
    same as a storage in which nothing was ever stored.

    Args:
        root: The configured storage root, which must exist and be private.
        scope: Whose files are asked about. Its directories may be missing, but one that is
            there has to be private as well.

    Raises:
        UploadStorageError: The storage cannot be used; the error holds no path.
    """
    base = Path(os.path.abspath(root))
    try:
        check_upload_directories(base, base)
        owner = base / scope.namespace / scope.owner_key
        for directory in (owner.parent, owner):
            try:
                check_upload_directories(base, directory)
            except FileNotFoundError:
                return
    except OSError:
        raise UploadStorageError("storage_unavailable") from None
