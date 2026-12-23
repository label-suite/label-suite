"""What happens after an annotator submitted the last item of a share (annotation-submission).

``after_all_submitted`` is the place for #740 to tell somebody. It is called after the commit and
never for a submission that only changed an answer; what goes wrong in it must not reach the
annotator, whose answer is stored by then.
"""

import logging
import uuid

__all__ = ["after_all_submitted"]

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
