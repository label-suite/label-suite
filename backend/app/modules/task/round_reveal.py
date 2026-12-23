"""When what others did in a dry-run round may be shown to its annotators (04-01 §揭露)."""

from datetime import datetime

from app.modules.task.work_states import RunType

__all__ = ["is_round_revealed"]


def is_round_revealed(run_type: RunType | None, completed_at: datetime | None) -> bool:
    """Return whether a dry-run round is revealed.

    A round is revealed from the moment it ended, which ``task_trial_round.completed_at``
    records once and never takes back. Whether its IAA is computed and what became of the task
    does not matter. A round that was still running when the task went back to draft never
    ended. The official run has no round and is not revealed by this function either; who asks
    about it looks at the run type.

    Args:
        run_type: The stage of the run, or ``None`` when it is not known.
        completed_at: When the round ended, or ``None`` when it did not or is not known.
    """
    return run_type == "dry_run" and completed_at is not None
