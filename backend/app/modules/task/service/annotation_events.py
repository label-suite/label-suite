"""What happens after an annotator submitted the last item of a share (annotation-submission).

``after_all_submitted`` is the place for #740 to tell somebody. It is called after the commit, and
never for a submission that changed a submitted answer; what goes wrong in it must not reach the
annotator, whose answer is stored by then.

It is told at least once, so whatever hangs on it has to be harmless when it is told again: when the
last two items are submitted at the same moment, and whenever a submission repeats what is stored
and nothing is left. The repeat makes up for a first time that failed between the commit and here.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable

__all__ = ["AllSubmitted", "after_all_submitted"]

type AllSubmitted = Callable[[uuid.UUID, uuid.UUID, uuid.UUID], Awaitable[None]]
"""What is told of the task, the run and the annotator's membership."""

_log = logging.getLogger(__name__)


async def after_all_submitted(
    task_id: uuid.UUID, run_id: uuid.UUID, membership_id: uuid.UUID
) -> None:
    """Take note that an annotator has submitted every item of a run they hold."""
    _log.info(
        "annotator submitted every item: task=%s run=%s membership=%s",
        task_id,
        run_id,
        membership_id,
    )
