"""Reading again when the dataset version went while it was read (#1295, D5).

Another project leader may replace the files of a draft at any moment. Whoever only reads gets the
new version then, from the first statement on, and never half of the old one. What takes several
transactions to read a version, as preparing its search texts does, uses ``whole_version`` itself.
"""

import uuid
from collections.abc import Awaitable, Callable

import app.modules.dataset.service as dataset_service
from app.modules.dataset.service import DatasetVersionGoneError

__all__ = ["DatasetVersionGoneError", "reread_when_replaced", "whole_version"]

whole_version = dataset_service.whole_version


async def reread_when_replaced[T](read: Callable[[], Awaitable[T]]) -> T:
    """Return what ``read`` returns, from the start again whenever its version has gone.

    A task is only ever bound to a later version, so this ends. The same version going twice
    means that the task is still bound to it, which is a fault and not a change of the files.

    Args:
        read: Reads which version the task is bound to now, and then everything it needs of it.

    Raises:
        DatasetVersionGoneError: The same version was gone twice in a row.
        Exception: Whatever ``read`` raises, unchanged.
    """
    gone: uuid.UUID | None = None
    while True:
        try:
            return await read()
        except DatasetVersionGoneError as error:
            if error.version_id == gone:
                raise
            gone = error.version_id
