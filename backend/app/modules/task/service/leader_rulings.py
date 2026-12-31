"""Ruling on disputes nobody can arbitrate, as the project leader (spec 03-03 §負責人裁定).

Which units those are is said by ``repository/arbitration_rules.py`` alone, beside who may
arbitrate.
Every read is one ``read_snapshot``, in which the task, the role and the arbiters are looked up
again. The list tells of no answer, no key and no reason, and not that there are disputes for
arbiters. One unit is what an arbiter would get. Of an item he still has to annotate himself he gets
the question and how many items of each output type are in dispute, and nothing else of the unit;
how many is no secret, because he sees it get less. Nothing here tells of ground truth, of a split
or of a review nobody sent (Hard Rule 6).

Ruling goes the way of an arbiter's ruling (``arbitration``), with the same checks, the same writer
and the same order of locks: the task, his own membership, the slot, the unit. Everything that can
refuse it is asked before anything is locked, once the task is, before the run is compared, and once
the unit is. The roster and the memberships do not change while the task is locked, so what he rules
as is taken from the last of the three. An account that is disabled takes no such lock: it counts as
it is at that moment. The same ruling of the same account again is the first result, told by the
votes; it writes nothing, whatever has become of the unit, the round and the roster since.
"""

import asyncio
import logging
import uuid
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant, PermissionDeniedError
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import (
    ArbitrationAlreadyRuledError,
    ArbitrationConflictError,
    ArbitrationReviewChangedError,
    LeaderRulingNotOpenError,
    ReviewOwnItemPendingError,
)
from app.modules.task.item_fields import item_fields
from app.modules.task.item_summary import RunItem
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import AnnotationTaskRow, AnnotationWriteRepository
from app.modules.task.repository.arbitration_rules import Arbiters, open_among
from app.modules.task.repository.leader_rulings import (
    LeaderRulingRepository,
    OpenTotals,
    OpenUnit,
)
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.rulings import RulingRepository
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.ruled_state import ruled_state
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.leader_rulings import (
    HiddenItemsData,
    LeaderRulingData,
    LeaderRulingListData,
    LeaderRulingPageData,
    LeaderRulingUnitData,
    RulingOpening,
)
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.closing_actions import (
    ClosingActionRunner,
    get_closing_action_runner,
)
from app.modules.task.service.exception_items import person_data
from app.modules.task.service.exception_viewer import ExceptionViewerReader
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import AnnotatorName, annotator_names
from app.modules.task.service.ready_arbiters import ready_arbiters
from app.modules.task.service.review_facts import lock_for_review
from app.modules.task.service.ruling_data import arbitration_data, submitted_outputs
from app.modules.task.service.ruling_request import (
    PreparedRuling,
    is_same_ruling,
    prepared_ruling,
)
from app.modules.task.service.ruling_writer import RuledBy, RulingWriter
from app.modules.task.service.unit_rulings import UnitRulingReader, UnitRulings
from app.modules.task.service.workspace_parts import (
    field_data,
    get_output_settings_catalog,
    output_type_data,
)
from app.modules.task.work_states import ArbitrationChoice, RuledAs, RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["LeaderRulingService", "get_leader_ruling_service"]

_log = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class _Slot:
    """A slot of the stage a project leader names.

    Attributes:
        row: The task as he sees it.
        run_id: The run.
        unit_id: The slot, which is the unit's identity.
        item_id: Its item of the dataset.
        is_blocked: Whether he still has to annotate that himself.
    """

    row: AnnotationTaskRow
    run_id: uuid.UUID
    unit_id: uuid.UUID
    item_id: uuid.UUID
    is_blocked: bool


@dataclass(frozen=True, slots=True)
class _Sent:
    """A ruling that was sent, and by whom."""

    grant: AccessGrant
    run_type: RunType
    unit_id: str
    request: ReviewArbitrationRequest = field(repr=False)


class LeaderRulingService:
    """Answers for one granted project leader.

    Args:
        db: The request's session; a ruling is written and committed by ``runner``.
        runner: Runs that write as a closing action, over the same session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(
        self, db: AsyncSession, runner: ClosingActionRunner, *, catalog: WorkspaceCatalog
    ) -> None:
        self._db = db
        self._runner = runner
        self._catalog = catalog
        self._leaders = ExceptionViewerReader(db)
        self._open = LeaderRulingRepository(db)
        self._viewers = ReviewViewerRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)
        self._units = UnitRulingReader(db, catalog=catalog)
        self._rulings = RulingRepository(db)
        self._writer = RulingWriter(db, catalog=catalog)

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> LeaderRulingPageData:
        """Return one page of the units he can rule on, by item of the dataset and slot.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            limit: The page size, at most 100.
            offset: How many units to skip; past the end the page is empty.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no run.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            arbiters = await ready_arbiters(self._db, row.task_id)
            totals = await self._open.totals(run_id, arbiters)
            rows = (
                await self._open.page(run_id, arbiters, limit, offset)
                if offset < totals.units
                else []
            )
            item_ids = {each.dataset_item_id for each in rows}
            owed = await self._viewers.own_open_items(run_id, grant.principal.user_id, item_ids)
            names = await self._names(run_id, rows)
            labels = await self._texts.labels(
                [RunItem(each.dataset_item_id, each.list_position) for each in rows],
                named=await shows_ids(
                    self._prepared, row.config_version_id, [each.assignment_id for each in rows]
                ),
            )
        settings = frozen_settings(row)
        return LeaderRulingPageData(
            items=[
                LeaderRulingListData(
                    unit_id=each.assignment_id,
                    dataset_item_id=each.dataset_item_id,
                    sample_id=labels[each.dataset_item_id],
                    annotator=person_data(
                        names[each.dataset_item_id, each.annotator_membership_id]
                    ),
                    reviewer=person_data(names[each.dataset_item_id, each.reviewer_membership_id]),
                    item_count=each.item_count,
                    is_blocked=each.dataset_item_id in owed,
                )
                for each in rows
            ],
            total=totals.units,
            limit=limit,
            offset=offset,
            item_count=totals.items,
            opening=_opening(arbiters, totals),
            output_types=output_type_data(settings, row.config_version_id, self._catalog, locale),
            item_names=settings.item_names,
        )

    async def _names(
        self, run_id: uuid.UUID, rows: Sequence[OpenUnit]
    ) -> Mapping[tuple[uuid.UUID, uuid.UUID], AnnotatorName]:
        """Return what everybody on the page is called; two of one name on it are told apart."""
        item_ids = {each.dataset_item_id for each in rows}
        submitters = await self._viewers.submitters(run_id, item_ids)
        reviewers = await self._viewers.accounts_of({each.reviewer_membership_id for each in rows})
        people = {item_id: dict(submitters.get(item_id, {})) for item_id in item_ids}
        for each in rows:
            reviewer = each.reviewer_membership_id
            people[each.dataset_item_id][reviewer] = reviewers[reviewer]
        return await annotator_names(self._db, people)

    async def unit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str
    ) -> LeaderRulingUnitData:
        """Return one unit he can rule on.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            unit_id: The unit, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit that is open to him; none of it is told apart.
            LookupError: The unit has no submitted annotation; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            slot = await self._slot(grant, run_type, unit_id)
            row = slot.row
            arbiters = await ready_arbiters(self._db, row.task_id)
            if not await open_among(self._db, row.task_id, arbiters, [slot.unit_id]):
                raise NotFoundError
            content = await self._texts.answering(
                frozen_settings(row),
                row.dataset_version_id,
                slot.item_id,
                {},
                self._catalog.unplaced_spans(),
            )
            read = await self._units.read(row, slot.run_id, slot.unit_id)
        unit = await asyncio.to_thread(self._units.worked_out, read)
        return LeaderRulingUnitData(
            unit_id=slot.unit_id,
            fields=field_data(item_fields(content.columns, content.values)),
            answer=None if slot.is_blocked else submitted_outputs(unit),
            review_revision=None if slot.is_blocked else str(unit.review_version),
            arbitration=None if slot.is_blocked else arbitration_data(unit),
            hidden_items=_hidden(unit) if slot.is_blocked else [],
            is_blocked=slot.is_blocked,
        )

    async def _slot(self, grant: AccessGrant, run_type: RunType, unit_id: str) -> _Slot:
        """Return the slot he names, before anything is asked of its unit.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                slot that still counts.
        """
        try:
            wanted = uuid.UUID(unit_id)
        except ValueError:
            raise NotFoundError from None
        row, run_id = await self._leaders.stage(grant, run_type)
        found = await self._viewers.slot(run_id, wanted)
        if found is None:
            raise NotFoundError
        owed = await self._viewers.own_open_items(run_id, grant.principal.user_id, [found.item_id])
        return _Slot(row, run_id, wanted, found.item_id, is_blocked=bool(owed))

    async def rule(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: str,
        request: ReviewArbitrationRequest,
    ) -> LeaderRulingData:
        """Rule on every item in dispute in a unit.

        Args:
            grant: The grant of a project leader.
            run_type: The stage the unit belongs to.
            unit_id: The unit, as it came.
            request: The ruling.

        Returns:
            What the ruling left, whatever has become of the unit since it was sent first.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit; the two are never told apart.
            ReviewOwnItemPendingError: He still has to annotate the item himself.
            ArbitrationAlreadyRuledError: Somebody has ruled on it, or he in another way.
            ArbitrationReviewChangedError: He has not seen the last review of it.
            LeaderRulingNotOpenError: An arbiter can rule on it.
            ArbitrationItemsError: The ruling does not have every item exactly once.
            ArbitrationInvalidError: An item was not decided or the choices do not fit together.
            ArbitrationConflictError: The run is over or the database gave up on a concurrent
                write.
            Exception: Whatever the database raises, after a rollback, unchanged. When that is
                after the commit, the ruling is stored.
        """
        sent = _Sent(grant, run_type, unit_id, request)
        async with read_snapshot(self._db):
            slot, now = await self._look(sent)
            if isinstance(now, LeaderRulingData):
                return now
            read = await self._units.read(slot.row, slot.run_id, slot.unit_id)
        unit = await asyncio.to_thread(self._units.worked_out, read)
        prepared = await asyncio.to_thread(prepared_ruling, unit, request.items)
        return await self._send(sent, slot, prepared)

    async def _look(self, sent: _Sent) -> tuple[_Slot, LeaderRulingData | RuledAs]:
        """Return the slot, and as what he would rule on it or what this very ruling has left.

        Asked three times: before anything is locked, once the task is, and once the unit is.
        """
        slot = await self._slot(sent.grant, sent.run_type, sent.unit_id)
        if slot.is_blocked:
            raise ReviewOwnItemPendingError
        unit = await self._open.standing(slot.unit_id, sent.grant.principal.user_id)
        if unit is None:
            raise NotFoundError
        # A unit that was ruled on is never reviewed again, so its last review is the one.
        has_seen = sent.request.review_revision == str(unit.review_version)
        if unit.ruled_by_him and has_seen:
            votes = await self._rulings.votes(slot.unit_id)
            if is_same_ruling(votes, sent.request.items):
                return slot, _left_by(vote.choice for vote in votes)
        if unit.ruled:
            raise ArbitrationAlreadyRuledError
        if not unit.in_dispute or not has_seen:
            raise ArbitrationReviewChangedError
        arbiters = await ready_arbiters(self._db, slot.row.task_id)
        rules_as = arbiters.leader_rules_as
        opened = await open_among(self._db, slot.row.task_id, arbiters, [slot.unit_id])
        if rules_as is None or not opened:
            raise LeaderRulingNotOpenError
        return slot, rules_as

    async def _send(self, sent: _Sent, slot: _Slot, prepared: PreparedRuling) -> LeaderRulingData:
        """Store the ruling as a closing action; the round may end with it, which is not told."""

        async def replay(_membership_id: uuid.UUID) -> Replayed[LeaderRulingData] | None:
            """Look again under the task's lock, before it is asked whether the run goes on."""
            _, now = await self._look(sent)
            return Replayed(now) if isinstance(now, LeaderRulingData) else None

        votes, ruled_as = prepared.ruling.votes, list[RuledAs]()

        async def write(locked: LockedRun) -> LeaderRulingData:
            ruled_as.append(await self._write(locked, sent, prepared))
            return _left_by(vote.choice for vote in votes)

        action = ClosingAction(
            task_id=slot.row.task_id,
            run_id=slot.run_id,
            principal=sent.grant.principal,
            task_role="project_leader",
            stale=ArbitrationConflictError,
        )
        try:
            left = await self._runner.run(action, write, replay=replay)
        except PermissionDeniedError:
            # He leads the task no longer. What else he is in it is not told: only the role in the
            # path counts, as at the beginning of the request.
            raise NotFoundError from None
        if ruled_as:
            _log.info(
                "leader ruled: task=%s run=%s unit=%s as=%s items=%d",
                slot.row.task_id,
                slot.run_id,
                slot.unit_id,
                ruled_as[-1],
                len(votes),
            )
        return left

    async def _write(self, locked: LockedRun, sent: _Sent, prepared: PreparedRuling) -> RuledAs:
        """Lock, look again and write; return as what he ruled. The runner commits."""
        principal, unit_id = sent.grant.principal, prepared.unit.assignment_id
        member = await AnnotationWriteRepository(self._db).touch_membership(
            locked.task_id, principal.user_id, "project_leader", locked.now
        )
        if member != locked.membership_id:
            raise NotFoundError
        if await lock_for_review(self._db, locked.task_id, unit_id) is None:
            raise NotFoundError
        _, now = await self._look(sent)
        if isinstance(now, LeaderRulingData):
            raise RuntimeError("a unit was ruled on although its task was locked")
        by = RuledBy(
            task_role="project_leader",
            ruled_as=now,
            account_session_id=principal.session_id,
            started_at=sent.request.started_at,
            lead_time_ms=sent.request.lead_time_ms,
        )
        await self._writer.write(locked, prepared.unit, prepared.ruling, by)
        return now


def _left_by(choices: Iterable[ArbitrationChoice]) -> LeaderRulingData:
    """Return what a ruling with these choices left."""
    made = tuple(choices)
    return LeaderRulingData(state=ruled_state(made), exception_count=made.count("neither"))


def _opening(arbiters: Arbiters, totals: OpenTotals) -> RulingOpening:
    """Return why he rules; ``none`` when there are arbiters and nothing they cannot rule on."""
    if arbiters.leader_rules_as == "leader_no_arbiter":
        return "no_arbiter"
    return "arbiters_involved" if totals.units else "none"


def _hidden(unit: UnitRulings) -> list[HiddenItemsData]:
    """Return how many items of each output type are in dispute, in the settings' order."""
    counts = Counter(item.output_type for item in unit.disputes.items)
    return [HiddenItemsData(output_type=kind, count=count) for kind, count in counts.items()]


def get_leader_ruling_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    runner: Annotated[ClosingActionRunner, Depends(get_closing_action_runner)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> LeaderRulingService:
    """FastAPI dependency: a ``LeaderRulingService`` over the request's session."""
    return LeaderRulingService(db, runner, catalog=WorkspaceCatalog(types, settings))
