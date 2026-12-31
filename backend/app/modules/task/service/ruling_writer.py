"""Writing a ruling on a unit, for an arbiter or a project leader.

``ruling_of`` works out everything a ruling leaves before anything is locked, and ``RulingWriter``
only writes it (annotation-arbitration D6, D7, D10). Whoever calls has decided who may rule, holds
the locks of the task, the membership, the slot and the unit, and has made sure since that nobody
has ruled and that the last review is still the one that was looked at.

One event is written per item. What was taken comes first, in the order of the items, and what was
left to the project leader last: the events have the same time, and the last one written is the last
action of the unit wherever that is shown. An answer that changed is kept once per output type, as
it is after the whole ruling, or a unit with many items would hold as many copies of it.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.closing import LockedRun
from app.modules.task.dispute_items import DisputeItem
from app.modules.task.final_answer import final_answer, ruled_answer
from app.modules.task.history_types import HistoryItem, HistoryWrite
from app.modules.task.repository.rulings import RulingRepository, VoteValues
from app.modules.task.ruled_state import RuledState, ruled_state
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.unit_rulings import UnitRulings
from app.modules.task.work_states import ArbitrationChoice, RuledAs
from app.modules.task.work_timing import work_timing
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ItemRuling", "Ruling", "RulingWriter", "RuledBy", "ruling_of"]


@dataclass(frozen=True, slots=True)
class ItemRuling:
    """What was decided on one item, and why; an empty reason when none was given."""

    choice: ArbitrationChoice
    reason: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class RuledBy:
    """Who rules and how long it took him.

    Attributes:
        task_role: The task role he acts in.
        ruled_as: The same with the reason why a project leader has to, as it is while the task is
            locked: the votes keep it, because nobody could tell later.
        account_session_id: The sign-in session of the request.
        started_at: When he opened the unit, as the browser reckons it.
        lead_time_ms: How long the page was visible since then; ``None`` when not measured.
    """

    task_role: TaskRole
    ruled_as: RuledAs
    account_session_id: uuid.UUID | None
    started_at: datetime
    lead_time_ms: int | None


@dataclass(frozen=True, slots=True)
class Ruling:
    """Everything a ruling leaves.

    Attributes:
        votes: One per item, in their order.
        events: One per item, as they are to be written.
        final: The final answer as it is stored; ``None`` when something is left to the leader.
    """

    votes: tuple[VoteValues, ...]
    events: tuple[HistoryItem, ...]
    final: dict[str, Any] | None = field(repr=False)


def _changes(item: DisputeItem, choice: ArbitrationChoice) -> bool:
    """Return whether a choice changes the answer: two that are undecidable are the same one."""
    kinds = {item.annotator.kind, item.reviewer.kind}
    return choice == "reviewer" and kinds != {"undecidable"}


def ruling_of(unit: UnitRulings, decided: Sequence[ItemRuling]) -> Ruling:
    """Return what a ruling leaves; it can be slow and is not for the event loop.

    Args:
        unit: The unit; nobody has ruled on it.
        decided: What was decided on each item, in their order; the choices fit together
            (``final_answer.misfits``).

    Raises:
        ValueError: There is not one decision per item; a fault of the caller.
    """
    items, choices = unit.disputes.items, [each.choice for each in decided]
    final = final_answer(unit.annotator, unit.disputes, choices, unit.rules)
    after = final.outputs or ruled_answer(unit.annotator, unit.disputes, choices, unit.rules)
    snapshot = {"outputs": [dict(each) for each in after]}
    votes = tuple(
        VoteValues(uuid.uuid4(), item.output_type, item.item_key, each.choice, each.reason)
        for item, each in zip(items, decided, strict=True)
    )
    order = sorted(range(len(items)), key=lambda number: choices[number] == "neither")
    # The last one of an output type stays in the mapping.
    last = {
        items[number].output_type: number
        for number in order
        if _changes(items[number], choices[number])
    }
    return Ruling(
        votes=votes,
        events=tuple(
            HistoryItem(
                assignment_id=unit.assignment_id,
                action="adjudicated",
                output_key=items[number].output_type,
                reason=votes[number].reason,
                answer_changed=_changes(items[number], choices[number]),
                snapshot=snapshot if last.get(items[number].output_type) == number else None,
                source_id=votes[number].id,
            )
            for number in order
        ),
        final=None if final.outputs is None else final.payload,
    )


class RulingWriter:
    """Writes a ruling inside a closing action; never commits.

    Args:
        db: The caller's session, whose transaction holds the locks.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._rulings = RulingRepository(db)

    async def write(
        self, locked: LockedRun, unit: UnitRulings, ruling: Ruling, by: RuledBy
    ) -> RuledState:
        """Write the votes, the unit, the final answer when nothing is left, and the history.

        Args:
            locked: The proof of the task's lock; its membership is who rules.
            unit: The unit, whose lock the caller holds as well.
            ruling: What ``ruling_of`` made of it.
            by: Who rules.

        Returns:
            The state it left the unit in.

        Raises:
            RuntimeError: The unit is not as it was found, so nobody held the lock.
            Exception: Whatever the database raises, unchanged.
        """
        settled = ruling.final is not None
        await self._rulings.record(
            locked,
            unit.assignment_id,
            review_id=unit.review_id,
            review_version=unit.review_version,
            votes=ruling.votes,
            ruled_as=by.ruled_as,
            settled=settled,
        )
        if ruling.final is not None:
            await self._rulings.settle(locked, unit.assignment_id, ruling.final)
        await record_history(
            self._db,
            HistoryWrite(
                task_id=locked.task_id,
                actor_membership_id=locked.membership_id,
                actor_task_role=by.task_role,
                account_session_id=by.account_session_id,
                at=locked.now,
                timing=work_timing(by.started_at, by.lead_time_ms, locked.now),
                items=ruling.events,
            ),
            types=self._catalog.types,
            settings=self._catalog.settings,
        )
        return ruled_state(vote.choice for vote in ruling.votes)
