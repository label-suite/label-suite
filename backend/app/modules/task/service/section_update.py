"""Saving a task's sampling and review sections (spec 03-03 §抽樣設定, §審核設定; design D5).

``TaskSectionUpdateService`` runs after ``require_permission`` has granted the request
(``task.detail.edit`` for the sampling, ``task.members.manage`` for the review roster, both
with ``TASK_DRAFT_ONLY``) and the router has read the bounded body. Every save follows the
settings skeleton: read the open task, compare the ``revision`` (``409
TASK_SETTINGS_CONFLICT``), check the content (``400 TASK_SETTINGS_INVALID``, paths and
codes only), write nothing when nothing changed, otherwise write in one conditional
``UPDATE`` and read the settings back in the same transaction before committing. When the
conditional write matches no row, ``explain_refusal`` tells why.

The review roster lists the task's active reviewers, named through ``member_directory``
and never by Email; its save replaces only the rows of active reviewers, so a disabled
reviewer's row stays and counts again once the reviewer is enabled. A roster read before a
member change carries an old ``revision``, because member changes move the task's
``updated_at``, so its save is a conflict (api-contract U9).

The sampling save replaces every target agreement threshold with the ones sent, which
``check_agreement_thresholds`` checks against the registered defaults. It also refuses
turning isolation off without ``confirmIsolationOff`` (``409
TASK_ISOLATION_OFF_UNCONFIRMED``), records a real isolation change as
``task.isolation_changed`` in the same transaction, and clears every reset mark of the
section: the sample's and the thresholds'.
Time comes from the injected clock, read once per save and shared with the audit record.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.agreement_targets import check_agreement_thresholds, effective_targets
from app.modules.task.errors import (
    TaskIsolationOffUnconfirmedError,
    TaskNotDraftError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
)
from app.modules.task.models.tasks import MIN_ANNOTATORS_FLOOR
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.repository import (
    ISOLATION_CHANGED,
    ReviewRosterRepository,
    RosterEntry,
    RosterRow,
    SamplingValues,
    TaskSectionRepository,
    TaskSettingsRepository,
    TaskSettingsRow,
)
from app.modules.task.schemas import (
    TaskReviewRosterData,
    TaskReviewRosterEligibleData,
    TaskReviewRosterUpdate,
    TaskSamplingUpdate,
    TaskSettingsDetailData,
)
from app.modules.task.service import member_directory
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.settings import TaskSettingsService, stored_settings_of
from app.modules.task.task_create_rules import CreateProblem
from app.modules.task.task_settings_rules import revision_of, updated_at_of

__all__ = [
    "TaskSectionUpdateService",
    "build_task_section_update_service",
    "get_task_section_update_service",
]

_DRAFT = frozenset({"draft"})


def _sampling_problems(update: TaskSamplingUpdate, record_count: int) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    if not 1 <= update.sampling_value < record_count:
        problems.append(CreateProblem(("samplingValue",), "out_of_range"))
    if update.min_annotators < MIN_ANNOTATORS_FLOOR:
        problems.append(CreateProblem(("minAnnotators",), "below_minimum"))
    return problems


def _overrides(update: TaskSamplingUpdate) -> dict[str, float]:
    """Return the sent target thresholds as they are stored.

    Adding ``0.0`` turns ``-0.0`` into ``0.0`` and changes nothing else: PostgreSQL's
    ``jsonb`` has no negative zero, so the two databases would read back different values.
    """
    return {e.output_type: e.target_threshold + 0.0 for e in update.agreement_thresholds}


def _roster_problems(update: TaskReviewRosterUpdate, active: set[object]) -> list[CreateProblem]:
    """Return every problem of a roster save: empty, not assignable, repeated, no plain one."""
    if not update.reviewers:
        return [CreateProblem(("reviewers",), "required")]
    problems: list[CreateProblem] = []
    seen: set[object] = set()
    for position, entry in enumerate(update.reviewers):
        path = ("reviewers", position, "membershipId")
        if entry.membership_id not in active:
            problems.append(CreateProblem(path, "not_assignable"))
        elif entry.membership_id in seen:
            problems.append(CreateProblem(path, "duplicate"))
        seen.add(entry.membership_id)
    if all(entry.arbiter for entry in update.reviewers):
        problems.append(CreateProblem(("reviewers",), "no_plain_reviewer"))
    return problems


def _entries(rows: list[RosterRow]) -> list[RosterEntry]:
    return [RosterEntry(row.membership_id, row.arbiter) for row in rows if row.selected]


class TaskSectionUpdateService:
    """Saves the sampling and review sections of a task; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        roles: Reads the caller's effective roles when a write matched no row.
        reader: Reads the settings back after a save; over the same ``catalog``.
        catalog: The registered metrics and default thresholds.
        recorder: Writes the isolation change record; one bound to the save's ``now``
            when omitted.
        clock: The time of a save; read once per save.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        roles: TaskRoleReader,
        reader: TaskSettingsService,
        catalog: OutputTypeCatalog,
        recorder: AuditRecorder | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._roles = roles
        self._reader = reader
        self._catalog = catalog
        self._recorder = recorder
        self._tasks = TaskSettingsRepository(db)
        self._sections = TaskSectionRepository(db)
        self._rosters = ReviewRosterRepository(db)
        self._clock = clock

    async def review_roster(self, grant: AccessGrant) -> TaskReviewRosterData:
        """Return the task's active reviewers eligible for the roster, with the ``revision``.

        Args:
            grant: The ``task.members.manage`` grant of the task-scoped request.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            Exception: Whatever reading the task or the accounts raises, unchanged.
        """
        if grant.task_id is None:
            raise ValueError("the review roster needs a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        rows = await self._rosters.effective(row.id)
        names = await member_directory.accounts(self._db, {r.user_id for r in rows})
        eligible = []
        for reviewer in rows:
            account = names.get(reviewer.user_id)
            if account is None:
                raise LookupError("a reviewer's account cannot be read")
            eligible.append(
                TaskReviewRosterEligibleData(
                    membership_id=reviewer.membership_id,
                    name=account.name,
                    deleted_code=account.deleted_code,
                    selected=reviewer.selected,
                    arbiter=reviewer.selected and reviewer.arbiter,
                )
            )
        return TaskReviewRosterData(
            eligible_reviewers=eligible, revision=revision_of(row.updated_at)
        )

    async def update_review_roster(
        self, grant: AccessGrant, update: TaskReviewRosterUpdate
    ) -> TaskSettingsDetailData:
        """Save the review roster: the active reviewers on it, in order, and the arbiters.

        Args:
            grant: The ``task.members.manage`` grant of the task-scoped request.
            update: The roster as sent.

        Returns:
            The settings as stored after the save, with the new ``revision``.

        Raises:
            NotFoundError: The task does not exist or was archived, or the caller lost
                every effective role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskNotDraftError: The task left draft before the write.
            TaskSettingsConflictError: ``update.revision`` is not the current one; a member
                change since the read moved it on.
            TaskSettingsInvalidError: The roster breaks a rule; every problem is listed,
                never an identifier.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            row = await self._load(grant, update.revision)
            current = await self._rosters.effective(row.id)
            problems = _roster_problems(update, {r.membership_id for r in current})
            if problems:
                raise TaskSettingsInvalidError(errors=problem_details(problems))
            entries = [RosterEntry(e.membership_id, e.arbiter) for e in update.reviewers]
            if entries == _entries(current):
                data = await self._reader.detail(grant)
                await self._db.rollback()
                return data
            written = await self._sections.touch_draft(
                row.id,
                expected_updated_at=row.updated_at,
                leader_user_id=grant.principal.user_id,
                now=self._clock(),
            )
            if not written:
                await self._refuse(grant, row)
            await self._rosters.replace_active(row.id, entries)
            data = await self._reader.detail(grant)
            await self._db.commit()
            return data
        except BaseException:
            await self._db.rollback()
            raise

    async def _refuse(self, grant: AccessGrant, row: TaskSettingsRow) -> None:
        """Raise why a draft-only conditional write on ``row`` changed nothing."""
        await explain_refusal(
            self._db,
            self._roles,
            grant.principal,
            row.id,
            allowed=_DRAFT,
            refusal=TaskNotDraftError,
        )

    async def update_sampling(
        self, grant: AccessGrant, update: TaskSamplingUpdate
    ) -> TaskSettingsDetailData:
        """Save the sampling section: sample, minimum annotators, isolation and thresholds.

        Args:
            grant: The ``task.detail.edit`` grant of the task-scoped request.
            update: The section as sent.

        Returns:
            The settings as stored after the save, with the new ``revision``.

        Raises:
            NotFoundError: The task does not exist or was archived, or the caller lost
                every effective role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskNotDraftError: The task left draft before the write.
            TaskSettingsConflictError: ``update.revision`` is not the current one, or
                another save came first.
            TaskSettingsInvalidError: A value breaks a rule; every problem is listed.
            TaskIsolationOffUnconfirmedError: Isolation would turn off without
                ``confirmIsolationOff``.
            AuditEntryError: The isolation record does not match its registration (a
                bug); nothing is written.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            row = await self._load(grant, update.revision)
            stored = stored_settings_of(row)
            targets = effective_targets(
                self._catalog, stored.selection.output_types, row.agreement_overrides
            )
            problems = [
                *_sampling_problems(update, stored.dataset_record_count),
                *check_agreement_thresholds(update.agreement_thresholds, targets),
            ]
            if problems:
                raise TaskSettingsInvalidError(errors=problem_details(problems))
            turning_off = row.isolation_enabled and not update.isolation_enabled
            if turning_off and not update.confirm_isolation_off:
                raise TaskIsolationOffUnconfirmedError
            values = SamplingValues(
                sampling_value=update.sampling_value,
                min_annotators=update.min_annotators,
                isolation_enabled=update.isolation_enabled,
                reset_setting_keys=(),
                agreement_overrides=_overrides(update),
            )
            if values == SamplingValues(
                row.sampling_value,
                row.min_annotators,
                row.isolation_enabled,
                row.reset_setting_keys,
                row.agreement_overrides,
            ):
                data = await self._reader.detail(grant)
                await self._db.rollback()
                return data
            await self._write_sampling(grant, row, values)
            data = await self._reader.detail(grant)
            await self._db.commit()
            return data
        except BaseException:
            await self._db.rollback()
            raise

    async def _write_sampling(
        self, grant: AccessGrant, row: TaskSettingsRow, values: SamplingValues
    ) -> None:
        """Write the section and, when isolation changed, its record; never commits."""
        now = self._clock()
        written = await self._sections.update_sampling(
            row.id,
            expected_updated_at=row.updated_at,
            leader_user_id=grant.principal.user_id,
            values=values,
            now=now,
        )
        if not written:
            await self._refuse(grant, row)
        if values.isolation_enabled == row.isolation_enabled:
            return
        recorder = self._recorder or AuditRecorder(clock=lambda: now)
        recorder.record(
            self._db,
            AuditEntry(
                action=ISOLATION_CHANGED,
                target_type="task",
                target_id=str(row.id),
                actor=AuditActor.user(grant.principal.user_id, grant.principal.role),
                task_id=row.id,
                before={"isolation_enabled": row.isolation_enabled},
                after={"isolation_enabled": values.isolation_enabled},
                details={"reason_code": "sampling_settings"},
            ),
        )

    async def _load(self, grant: AccessGrant, revision: str) -> TaskSettingsRow:
        """Read the open task and refuse a ``revision`` that is not its current one."""
        if grant.task_id is None:
            raise ValueError("the task settings need a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError
        return row


def build_task_section_update_service(
    db: AsyncSession,
    *,
    recorder: AuditRecorder | None = None,
    reader: TaskSettingsService | None = None,
    catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
) -> TaskSectionUpdateService:
    """Return the service over ``db``.

    Args:
        db: The request's session.
        recorder: A stand-in audit recorder, for fault injection in tests.
        reader: A stand-in settings reader, for fault injection in tests; built over
            ``db`` when omitted.
        catalog: The registered metrics and default thresholds; the shipped ones when
            omitted.
    """
    return TaskSectionUpdateService(
        db,
        roles=TaskRoleReader(),
        reader=reader or TaskSettingsService(db, catalog=catalog),
        catalog=catalog,
        recorder=recorder,
    )


def get_task_section_update_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskSectionUpdateService:
    """FastAPI dependency: a ``TaskSectionUpdateService`` over the request's session."""
    return build_task_section_update_service(db, catalog=catalog)
