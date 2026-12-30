"""The state a ruling left its unit in, told by its votes (final-exceptions §仲裁的重送).

Whoever sends a ruling again gets the first answer again. By then the unit may be settled, because
what was left to the project leader was resolved, so its state now is not the one to tell. Votes are
never changed. Nothing here depends on who ruled or in which part. A pure function.
"""

from collections.abc import Iterable
from typing import Literal

from app.modules.task.work_states import ArbitrationChoice

__all__ = ["RuledState", "ruled_state"]

type RuledState = Literal["finalized", "disputed"]
"""Whether a ruling settled the unit or left something of it to the project leader."""


def ruled_state(choices: Iterable[ArbitrationChoice]) -> RuledState:
    """Return the state of a unit right after a ruling with these choices."""
    return "disputed" if "neither" in choices else "finalized"
