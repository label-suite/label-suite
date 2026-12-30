"""Ruling on a unit in dispute (spec 04-02 §仲裁版面; annotation-arbitration D2–D4).

It goes the way of sending a review (``review_submission``). First everything that can refuse it is
decided in a snapshot that only reads: whoever is refused has not waited for anybody, so not even
the time tells him that somebody is at work on the unit. That he still has to annotate the item
himself comes before anything of the unit, and who may rule before what became of it.

Then ``ClosingActionRunner`` locks the task, and the same questions are asked again twice. Once
before the run is compared: somebody else's ruling or a change of the review may have been the last
thing the round waited for, and whoever came second is told that and not only that the round is
over. Neither can be written without the task's lock, so what is read there does not change any
more. And once more with the slot and the unit locked (``lock_for_review``), because a reassignment
and a saved draft do not take the task's lock. From then on neither the run, the task nor a
membership is locked, and nothing is assigned.

- The same ruling on the same review by the same account is the first result again and writes
  nothing, also when the unit is settled and the round is over by now. That result is told by the
  votes, because the unit goes on when what the ruling left is resolved (``ruled_state``).
- A ruling cannot be changed: any other content is told that somebody has ruled.
- What was sent is compared with what is in dispute. A place is named by its number, and never its
  key, which holds text of the answer.
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Literal

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.schemas import ErrorDetail
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import (
    ArbitrationAlreadyRuledError,
    ArbitrationConflictError,
    ArbitrationInvalidError,
    ArbitrationNotAllowedError,
    ArbitrationReviewChangedError,
)
from app.modules.task.final_answer import MisfitCode, misfits
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    AnnotationWriteRepository,
)
from app.modules.task.repository.arbitration_rules import ruling_facts
from app.modules.task.repository.rulings import RulingRepository
from app.modules.task.ruled_state import RuledState, ruled_state
from app.modules.task.schemas.arbitration import ItemRulingRequest, ReviewArbitrationRequest
from app.modules.task.schemas.review_submission import ReviewSubmissionData
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.closing_actions import (
    ClosingActionRunner,
    get_closing_action_runner,
)
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES
from app.modules.task.service.review_actionable import ReviewActionableReader
from app.modules.task.service.review_events import AllReviewed, after_all_reviewed
from app.modules.task.service.review_facts import lock_for_review
from app.modules.task.service.review_viewer import LocatedUnit, ReviewViewerReader
from app.modules.task.service.ruling_writer import (
    ItemRuling,
    RuledBy,
    Ruling,
    RulingWriter,
    ruling_of,
)
from app.modules.task.service.unit_rulings import DisputedUnit, UnitRulingReader, UnitRulings
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ArbitrationItemsError", "ArbitrationService", "get_arbitration_service"]

_log = logging.getLogger(__name__)

type _Place = tuple[int | None, Literal["unknown_option", "duplicate", "required"]]
type _Code = Literal["ruling_required"] | MisfitCode

_MESSAGES: Mapping[_Code, str] = {
    "ruling_required": "A ruling is required",
    "overlap": ANSWER_PROBLEM_MESSAGES["overlap"],
    "too_many": ANSWER_PROBLEM_MESSAGES["too_many"],
}
"""The fixed English message of each code of an item."""


class ArbitrationItemsError(ValueError):
    """The ruling does not have every item in dispute exactly once.

    Attributes:
        problems: The place of each one that is too many, from 0, or ``None`` for one that is
            missing, and what is wrong. It holds nothing that was sent.
    """

    def __init__(self, problems: Sequence[_Place]):
        super().__init__("a ruling does not have every item once")
        self.problems = tuple(problems)


@dataclass(frozen=True, slots=True)
class _Unit:
    """A unit the caller may rule on, or has ruled on in the same way.

    Attributes:
        row: The task as he sees it.
        run_id: The unit's run.
        located: The unit and who he is.
        earlier: What this very ruling answered when it was sent before.
    """

    row: AnnotationTaskRow
    run_id: uuid.UUID
    located: LocatedUnit
    earlier: RuledState | None


@dataclass(frozen=True, slots=True)
class _Order:
    """Where each item in dispute is in the request.

    Attributes:
        places: The place of each, in the order of the items.
    """

    places: tuple[int, ...]

    @classmethod
    def of(cls, sent: Sequence[ItemRulingRequest], unit: UnitRulings) -> "_Order":
        """Return it.

        Raises:
            ArbitrationItemsError: An item is missing, there twice or not in dispute.
        """
        wanted = {(item.output_type, item.item_key) for item in unit.disputes.items}
        problems: list[_Place] = []
        found: dict[tuple[str, str], int] = {}
        for place, each in enumerate(sent):
            key = (each.output_type, each.item_key)
            if key not in wanted:
                problems.append((place, "unknown_option"))
            elif key in found:
                problems.append((place, "duplicate"))
            else:
                found[key] = place
        if len(found) < len(wanted):
            problems.append((None, "required"))
        if problems:
            raise ArbitrationItemsError(problems)
        return cls(tuple(found[i.output_type, i.item_key] for i in unit.disputes.items))


@dataclass(frozen=True, slots=True)
class _Prepared:
    """A ruling that can be written, and the unit it is on."""

    unit: UnitRulings = field(repr=False)
    ruling: Ruling


def _prepared(unit: UnitRulings, sent: Sequence[ItemRulingRequest]) -> _Prepared:
    """Work out what the ruling leaves; it can be slow.

    Raises:
        ArbitrationItemsError: The ruling does not have every item in dispute exactly once.
        ArbitrationInvalidError: An item was not decided or the choices do not fit together; it
            has everything that is wrong, by the places of the request.
    """
    places = _Order.of(sent, unit).places
    in_order = [sent[place] for place in places]
    choices = [each.choice for each in in_order]
    wrong: list[tuple[int, _Code]] = [
        (place, "ruling_required")
        for place, choice in zip(places, choices, strict=True)
        if choice is None
    ]
    wrong += [
        (places[each.item], each.code)
        for each in misfits(unit.annotator, unit.disputes, choices, unit.rules)
    ]
    if wrong:
        raise ArbitrationInvalidError(
            errors=[
                ErrorDetail(
                    location="body", field=f"items.{place}", code=code, message=_MESSAGES[code]
                )
                for place, code in sorted(wrong, key=lambda each: each[0])
            ]
        )
    decided = [ItemRuling(each.choice, each.reason) for each in in_order if each.choice is not None]
    return _Prepared(unit, ruling_of(unit, decided))


class ArbitrationService:
    """Sends the rulings of one granted reviewer.

    Args:
        db: The request's session; written and committed by ``runner``.
        runner: Runs the write as a closing action, over the same session.
        catalog: The platform's output types and what each one declares.
        all_reviewed: What is told, at least once, that nothing waits for a reviewer any more.
    """

    def __init__(
        self,
        db: AsyncSession,
        runner: ClosingActionRunner,
        *,
        catalog: WorkspaceCatalog,
        all_reviewed: AllReviewed = after_all_reviewed,
    ) -> None:
        self._db = db
        self._runner = runner
        self._tasks = AnnotationTaskRepository(db)
        self._viewers = ReviewViewerReader(db)
        self._units = UnitRulingReader(db, catalog=catalog)
        self._rulings = RulingRepository(db)
        self._writer = RulingWriter(db, catalog=catalog)
        self._left = ReviewActionableReader(db, all_reviewed=all_reviewed)

    async def submit(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: str,
        request: ReviewArbitrationRequest,
    ) -> ReviewSubmissionData:
        """Rule on every item in dispute in a unit.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage the unit belongs to.
            unit_id: The unit, as it came.
            request: The ruling.

        Returns:
            The state the ruling left the unit in and where the caller can go on.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit; the two are never told apart.
            ReviewOwnItemPendingError: The caller still has to annotate the item himself.
            ArbitrationNotAllowedError: He is no arbiter, or reviewed or annotated the unit.
            ArbitrationAlreadyRuledError: Somebody has ruled on it, or he in another way.
            ArbitrationReviewChangedError: He has not seen the last review of it.
            ArbitrationItemsError: The ruling does not have every item exactly once.
            ArbitrationInvalidError: An item was not decided or the choices do not fit together.
            ArbitrationConflictError: The run is over or the database gave up on a concurrent
                write.
            Exception: Whatever the database raises, after a rollback, unchanged. When that is
                after the commit, the ruling is stored.
        """
        try:
            wanted = uuid.UUID(unit_id)
        except ValueError:
            raise NotFoundError from None
        async with read_snapshot(self._db):
            found = await self._open_unit(grant, run_type, wanted, request)
            known = found.earlier or await self._units.read(found.row, found.run_id, wanted)
        if isinstance(known, DisputedUnit):
            unit = await asyncio.to_thread(self._units.worked_out, known)
            prepared = await asyncio.to_thread(_prepared, unit, request.items)
            state = await self._send(grant, run_type, request, found, prepared)
        else:
            state = known
        actionable = await self._left.after_sending(
            found.located.viewer, found.row.task_id, found.run_id
        )
        return ReviewSubmissionData(state=state, actionable=actionable)

    async def _open_unit(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: uuid.UUID,
        request: ReviewArbitrationRequest,
    ) -> _Unit:
        """Return the unit when the caller may rule on it as it is now, or has sent this already.

        Asked three times: before anything is locked, once the task is, and once the unit is.
        """
        row = await find_granted_task(self._tasks, grant)
        run_id = row.run_id(run_type)
        if run_id is None:
            raise NotFoundError
        located = await self._viewers.locate(row, run_id, grant.principal.user_id, unit_id)
        unit = located.unit
        facts = await ruling_facts(self._db, located.viewer, unit_id)
        # A unit that was ruled on is never reviewed again, so its last review is the one.
        has_seen = request.review_revision == str(facts.review_version)
        if facts.ruled_by_him and has_seen:
            earlier = await self._first_answer(unit_id, request)
            if earlier is not None:
                return _Unit(row, run_id, located, earlier)
        if facts.is_party:
            raise ArbitrationNotAllowedError
        if unit.ruled:
            raise ArbitrationAlreadyRuledError
        if unit.state != "disputed" or not has_seen:
            raise ArbitrationReviewChangedError
        return _Unit(row, run_id, located, None)

    async def _first_answer(
        self, unit_id: uuid.UUID, request: ReviewArbitrationRequest
    ) -> RuledState | None:
        """Return what the ruling on a unit answered when it is the one that was sent again.

        Its order does not matter; ``None`` when it is another one.
        """
        votes = await self._rulings.votes(unit_id)
        stored = {(v.output_key, v.item_key): (v.choice, v.reason) for v in votes}
        sent = {(e.output_type, e.item_key): (e.choice, e.reason) for e in request.items}
        is_same = len(sent) == len(request.items) and sent == stored
        return ruled_state(vote.choice for vote in votes) if is_same else None

    async def _send(
        self,
        grant: AccessGrant,
        run_type: RunType,
        request: ReviewArbitrationRequest,
        found: _Unit,
        prepared: _Prepared,
    ) -> RuledState:
        """Store the ruling as a closing action; the round may end with it, which is not told."""
        unit_id = prepared.unit.assignment_id

        async def replay(_membership_id: uuid.UUID) -> Replayed[RuledState] | None:
            """Look again under the task's lock, before it is asked whether the run goes on."""
            earlier = (await self._open_unit(grant, run_type, unit_id, request)).earlier
            return None if earlier is None else Replayed(earlier)

        async def write(locked: LockedRun) -> RuledState:
            return await self._write(locked, grant, run_type, request, prepared)

        action = ClosingAction(
            task_id=found.row.task_id,
            run_id=found.run_id,
            principal=grant.principal,
            task_role="reviewer",
            stale=ArbitrationConflictError,
        )
        state = await self._runner.run(action, write, replay=replay)
        _log.info(
            "ruling sent: task=%s run=%s unit=%s state=%s",
            found.row.task_id,
            found.run_id,
            unit_id,
            state,
        )
        return state

    async def _write(
        self,
        locked: LockedRun,
        grant: AccessGrant,
        run_type: RunType,
        request: ReviewArbitrationRequest,
        prepared: _Prepared,
    ) -> RuledState:
        """Lock, look again and write; the runner commits."""
        unit_id = prepared.unit.assignment_id
        member = await AnnotationWriteRepository(self._db).touch_membership(
            locked.task_id, grant.principal.user_id, "reviewer", locked.now
        )
        if member != locked.membership_id:
            raise NotFoundError
        if await lock_for_review(self._db, locked.task_id, unit_id) is None:
            raise NotFoundError
        found = await self._open_unit(grant, run_type, unit_id, request)
        if found.earlier is not None:
            raise RuntimeError("a unit was ruled on although its task was locked")
        by = RuledBy(
            "reviewer", grant.principal.session_id, request.started_at, request.lead_time_ms
        )
        return await self._writer.write(locked, prepared.unit, prepared.ruling, by)


def get_arbitration_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    runner: Annotated[ClosingActionRunner, Depends(get_closing_action_runner)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ArbitrationService:
    """FastAPI dependency: an ``ArbitrationService`` over the request's session."""
    return ArbitrationService(db, runner, catalog=WorkspaceCatalog(types, settings))
