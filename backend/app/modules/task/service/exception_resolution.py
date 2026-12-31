"""Resolving what an arbiter took neither side of (spec 04-02 §最終例外池; final-exceptions E4–E7).

It goes the way of a ruling (``arbitration``). First everything that can refuse it is decided in a
snapshot that only reads: whoever is refused has not waited for anybody. That he still has to
annotate the item himself comes before anything of it, and whether he has sent this very request
before what became of the item.

Then ``ClosingActionRunner`` locks the task, and all of it is asked again before the run is
compared: somebody else's resolution may have been the last thing the round waited for, and whoever
comes second is told what happened to his item and not only that the round is over. Resolutions and
rulings cannot be written without the task's lock, so what is read there does not change any more.
What he still owes is asked once more with the slot and the unit locked, because handing out an
annotation does not take the task's lock.

The locks are taken in one order, that of every closing action: the task, his own membership, the
slot, the unit (``lock_for_review``). After that nothing is locked: only rows that point at the unit
are added and the unit is settled. Where he can go on is read after the commit.

- One request is one confirmation. The same request of the same account is the first result again
  and writes nothing, whoever resolved something else in between: it is known by its digest.
- Whether the unit was settled or the round ended is not told, also not in the log.
"""

import asyncio
import hashlib
import json
import logging
import uuid
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant, PermissionDeniedError
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import ExceptionAlreadyResolvedError, ExceptionConflictError
from app.modules.task.history_types import HistoryWrite
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import AnnotationTaskRow, AnnotationWriteRepository
from app.modules.task.repository.exceptions import ExceptionRepository, LocatedException
from app.modules.task.repository.resolutions import Batch, ResolutionRepository
from app.modules.task.repository.rulings import RulingCounts, RulingRepository
from app.modules.task.schemas.exceptions import (
    ExceptionResolutionData,
    ExceptionResolutionRequest,
)
from app.modules.task.service.closing_actions import (
    ClosingActionRunner,
    get_closing_action_runner,
)
from app.modules.task.service.exception_plan import ResolutionPlan, plan_resolution
from app.modules.task.service.exception_unit import ExceptionUnitReader
from app.modules.task.service.exception_viewer import ExceptionViewerReader
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.review_facts import lock_for_review
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.work_states import RunType
from app.modules.task.work_timing import work_timing
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ExceptionResolutionService", "get_exception_resolution_service"]

_log = logging.getLogger(__name__)


def _digest(exception_id: uuid.UUID, request: ExceptionResolutionRequest) -> str:
    """Return what tells one request from another: everything but how long it took him."""
    own = request.custom_answer
    told = [
        str(exception_id),
        request.resolution_revision,
        request.action,
        request.reason,
        None if own is None else [own.value, own.bypassed],
    ]
    return hashlib.sha256(json.dumps(told, sort_keys=True).encode()).hexdigest()


@dataclass(slots=True)
class _Sent:
    """One request on its way.

    Attributes:
        grant: The grant of the project leader.
        run_type: The stage.
        exception_id: The item, as it came.
        request: What he decided.
        row: The task as he saw it.
        run_id: The run of the stage.
        located: The item.
        digest: What finds the same request again.
        plan: What it leaves, as the unit was when that was worked out last.
    """

    grant: AccessGrant
    run_type: RunType
    exception_id: str
    request: ExceptionResolutionRequest = field(repr=False)
    row: AnnotationTaskRow
    run_id: uuid.UUID
    located: LocatedException
    digest: str = field(repr=False)
    plan: ResolutionPlan


class ExceptionResolutionService:
    """Resolves the exceptions of one granted project leader.

    Args:
        db: The request's session; written and committed by ``runner``.
        runner: Runs the write as a closing action, over the same session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(
        self, db: AsyncSession, runner: ClosingActionRunner, *, catalog: WorkspaceCatalog
    ) -> None:
        self._db = db
        self._runner = runner
        self._catalog = catalog
        self._leaders = ExceptionViewerReader(db)
        self._units = ExceptionUnitReader(db, catalog=catalog)
        self._exceptions = ExceptionRepository(db)
        self._resolutions = ResolutionRepository(db)
        self._rulings = RulingRepository(db)
        self._counts = RulingCounts(db)

    async def resolve(
        self,
        grant: AccessGrant,
        run_type: RunType,
        exception_id: str,
        request: ExceptionResolutionRequest,
    ) -> ExceptionResolutionData:
        """Resolve one item, or with an answer of his own every item of its output type.

        Args:
            grant: The grant of a project leader.
            run_type: The stage the item belongs to.
            exception_id: The item, as it came.
            request: What he decided.

        Returns:
            How much is left in the stage and where he can go on.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                item; the two are never told apart.
            ReviewOwnItemPendingError: He still has to annotate the item of the dataset himself.
            ExceptionAlreadyResolvedError: The item, or what his own answer would take the place
                of, was resolved since he read it.
            ExceptionInvalidError: The decision is not possible or does not fit.
            ExceptionEntitiesChangedError: What would leave with it has changed since he read it.
            ExceptionConflictError: The run is over or the database gave up on a concurrent write.
            Exception: Whatever the database raises, after a rollback, unchanged. When that is
                after the commit, the resolution is stored.
        """
        user_id = grant.principal.user_id
        read = None
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            located = await self._leaders.locate(run_id, user_id, exception_id)
            unit_id = located.assignment_id
            digest = await asyncio.to_thread(_digest, located.id, request)
            if not await self._resolutions.was_sent(unit_id, user_id, digest):
                if not located.is_open:
                    raise ExceptionAlreadyResolvedError
                read = await self._units.read(row, run_id, located)
        if read is not None:
            unit = await asyncio.to_thread(self._units.worked_out, read)
            plan = await asyncio.to_thread(plan_resolution, unit, run_type, request)
            await self._send(
                _Sent(grant, run_type, exception_id, request, row, run_id, located, digest, plan)
            )
        async with read_snapshot(self._db):
            following = await self._exceptions.next_open(run_id, user_id, unit_id)
            pending = await self._counts.open_exceptions([run_id])
        return ExceptionResolutionData(
            pending_count=pending, next_id=following.id, has_blocked=following.has_blocked
        )

    async def _send(self, sent: _Sent) -> None:
        """Store it as a closing action; the round may end with it, which is not told."""

        async def replay(_membership_id: uuid.UUID) -> Replayed[None] | None:
            """Look again under the task's lock, before it is asked whether the run goes on."""
            return Replayed(None) if await self._look_again(sent) else None

        async def write(locked: LockedRun) -> None:
            await self._write(locked, sent)

        action = ClosingAction(
            task_id=sent.row.task_id,
            run_id=sent.run_id,
            principal=sent.grant.principal,
            task_role="project_leader",
            stale=ExceptionConflictError,
        )
        try:
            await self._runner.run(action, write, replay=replay)
        except PermissionDeniedError:
            # He leads the task no longer. That he is still something else in it is not told: only
            # the role in the path counts, as in ``ExceptionGrant``.
            raise NotFoundError from None
        _log.info(
            "exception resolved: task=%s run=%s unit=%s action=%s",
            sent.row.task_id,
            sent.run_id,
            sent.located.assignment_id,
            sent.request.action,
        )

    async def _look_again(self, sent: _Sent) -> bool:
        """Return whether the request was stored in the meantime, and work it out anew if need be.

        The caller holds the lock of the task, so nobody resolves anything until it is let go.

        Raises:
            AppError: Whatever refuses it now, as ``resolve`` says.
        """
        user_id, unit_id = sent.grant.principal.user_id, sent.located.assignment_id
        await self._leaders.stage(sent.grant, sent.run_type)
        located = await self._leaders.locate(sent.run_id, user_id, sent.exception_id)
        if await self._resolutions.was_sent(unit_id, user_id, sent.digest):
            return True
        if not located.is_open:
            raise ExceptionAlreadyResolvedError
        now = await self._resolutions.of_unit(unit_id)
        if max((each.batch_no for each in now), default=0) >= sent.plan.batch_no:
            disputed = await self._units.read_rulings(sent.row, sent.run_id, unit_id)
            unit = await asyncio.to_thread(self._units.again, sent.plan.unit, disputed)
            sent.plan = await asyncio.to_thread(plan_resolution, unit, sent.run_type, sent.request)
        return False

    async def _write(self, locked: LockedRun, sent: _Sent) -> None:
        """Lock, look again at what he owes and write; the runner commits."""
        principal, plan = sent.grant.principal, sent.plan
        unit_id = sent.located.assignment_id
        member = await AnnotationWriteRepository(self._db).touch_membership(
            locked.task_id, principal.user_id, "project_leader", locked.now
        )
        if member != locked.membership_id:
            raise NotFoundError
        unit = await lock_for_review(self._db, locked.task_id, unit_id)
        if unit is None:
            raise NotFoundError
        located = await self._leaders.locate(sent.run_id, principal.user_id, sent.exception_id)
        if not located.is_open or unit.state != "disputed":
            raise RuntimeError("an exception was resolved although its task was locked")
        own = sent.request.custom_answer
        await self._resolutions.record(
            locked,
            unit_id,
            Batch(
                ids=plan.ids,
                opened=sent.located.id,
                batch_no=plan.batch_no,
                action=sent.request.action,
                reason=sent.request.reason,
                custom_answer=None
                if own is None
                else {"value": own.value, "bypassed": own.bypassed},
                digest=sent.digest,
            ),
            settles=plan.final is not None,
        )
        if plan.final is not None:
            await self._rulings.settle(locked, unit_id, plan.final)
        await record_history(
            self._db,
            HistoryWrite(
                task_id=locked.task_id,
                actor_membership_id=locked.membership_id,
                actor_task_role="project_leader",
                account_session_id=principal.session_id,
                at=locked.now,
                timing=work_timing(sent.request.started_at, sent.request.lead_time_ms, locked.now),
                items=plan.events,
                left_out=plan.left_out if sent.request.action != "exclude" else frozenset(),
            ),
            types=self._catalog.types,
            settings=self._catalog.settings,
        )


def get_exception_resolution_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    runner: Annotated[ClosingActionRunner, Depends(get_closing_action_runner)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ExceptionResolutionService:
    """FastAPI dependency: an ``ExceptionResolutionService`` over the request's session."""
    return ExceptionResolutionService(db, runner, catalog=WorkspaceCatalog(types, settings))
