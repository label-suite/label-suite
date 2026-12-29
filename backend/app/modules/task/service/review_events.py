"""What happens after a reviewer has reviewed everything that waited for him (#1229).

``after_all_reviewed`` is the place for #740 to tell somebody. It is called after the commit, when
no unit of the run waits for his review or his ruling and none is held back by his own annotation;
what goes wrong in it must not reach him, whose review is stored by then.

It is told at least once, so whatever hangs on it has to be harmless when it is told again: when a
review is changed or sent once more while nothing is left, and when units come to him later and he
finishes those too.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable

__all__ = ["AllReviewed", "after_all_reviewed"]

type AllReviewed = Callable[[uuid.UUID, uuid.UUID, uuid.UUID], Awaitable[None]]
"""What is told of the task, the run and the reviewer's membership."""

_log = logging.getLogger(__name__)


async def after_all_reviewed(
    task_id: uuid.UUID, run_id: uuid.UUID, membership_id: uuid.UUID
) -> None:
    """Take note that nothing of a run waits for a reviewer any more."""
    _log.info(
        "reviewer reviewed every unit: task=%s run=%s membership=%s",
        task_id,
        run_id,
        membership_id,
    )
