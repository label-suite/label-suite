"""What happens once a publication is committed (system-design §發布後的接點).

``after_run_published`` is called once per publication, after its commit and never for a
replay. For now it writes one log line; #740 sends the "you were assigned a list" notice from
here. Whatever it adds must not raise: the publication already stands, so a failure here can
only be logged.
"""

import logging
import uuid
from dataclasses import dataclass

from app.modules.task.work_states import RunType

__all__ = ["RunPublished", "after_run_published"]

_log = logging.getLogger("app.modules.task.publication")


@dataclass(frozen=True)
class RunPublished:
    """A committed publication; no item, seed or revision note is part of it.

    Attributes:
        task_id: The task.
        run_id: The run.
        kind: The stage it publishes.
        round_no: Its round, or ``None`` for the official run.
        item_count: How many items it holds.
        assignee_ids: The memberships that got work, each once, in member-list order.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    kind: RunType
    round_no: int | None
    item_count: int
    assignee_ids: tuple[uuid.UUID, ...]


def after_run_published(published: RunPublished) -> None:
    """Log the publication: the task, the run, its kind and how many items it holds."""
    _log.info(
        "runPublished task=%s run=%s kind=%s items=%d",
        published.task_id,
        published.run_id,
        published.kind,
        published.item_count,
    )
