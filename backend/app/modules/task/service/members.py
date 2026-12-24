"""Changing task members (spec 03-03 §成員管理; design D7, D8).

``TaskMemberService`` adds the changes of member management to ``TaskMemberReads``. It runs
after ``require_permission(task.members.manage)`` has granted the request; there is no
status condition, so an open task's members change in any status. Every change locks the
task row first (``TaskMemberWriteRepository.lock_task``), so the last-leader rule and the
duplicate check cannot be raced, and the task's ``revision`` moves on. Disabling and
removing call each handler of ``member_lapse.MEMBERSHIP_LAPSE_HANDLERS`` in the same
transaction; any exception rolls the whole change back. A reviewer who is added or enabled takes
the reviews nobody has (``ReviewAssignment``), also in the transaction and before the row is read
back, so that the answer has them. Every real change adds one record to
the shared audit log through ``MemberEventWriter``, after its row was written and in the same
transaction (spec 03-03 §成員異動的稽核); a change that is refused or changes nothing adds none.
The service owns the transaction: it commits a change and rolls back on any failure.

Time comes from the injected clock. A change of a membership's status locks that row as well and
reads its time only then, so it is never dated before a submission it had to wait for: whether a
submitted answer may still be changed is decided by comparing the two (annotation-submission D3).
"""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.permissions import TASK_ROLES, TaskRole
from app.modules.task.errors import (
    TaskLastLeaderError,
    TaskMemberAccountUnavailableError,
    TaskMemberDuplicateError,
)
from app.modules.task.models import InvitationOutcome, TaskMemberInvitationTrace
from app.modules.task.repository import (
    MemberRow,
    TaskInvitationRepository,
    TaskMemberWriteRepository,
)
from app.modules.task.schemas import TaskMemberData, TaskMembershipCreate
from app.modules.task.service import member_directory, member_lapse, workload
from app.modules.task.service.member_lapse import AfterCommit, LapseKind, MembershipLapse
from app.modules.task.service.member_reads import TaskMemberReads, is_last_leader, member_data
from app.modules.task.service.membership_events import MemberAction, MemberEventWriter
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.review_assignment import ReviewAssignment
from app.modules.task.statuses import TASK_STATUSES

__all__ = [
    "TaskMemberService",
    "build_task_member_service",
    "get_task_member_service",
]


class TaskMemberService(TaskMemberReads):
    """Reads and changes a task's members for one granted caller.

    Args:
        db: The request's session; written and committed by the changes.
        mail_configured: Whether the deployment can send invitations.
        clock: The time: read once for a whole read of the list, so all its invitations are judged
            alike; for a change of a member's status only after both rows are locked.
        recorder: Writes the audit record; given by tests only, to let it fail.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        mail_configured: bool,
        clock: Clock = utc_now,
        recorder: AuditRecorder | None = None,
    ) -> None:
        super().__init__(db, mail_configured=mail_configured, clock=clock)
        self._writes = TaskMemberWriteRepository(db)
        self._invitations = TaskInvitationRepository(db)
        self._events = MemberEventWriter(db, recorder=recorder)
        self._reviews = ReviewAssignment(db)

    async def add(self, grant: AccessGrant, request: TaskMembershipCreate) -> TaskMemberData:
        """Add an account to the task as an active member with one role.

        The same Email's invitation for that role, expired or not, is settled in the same
        transaction and its link leaves a trace.

        Raises:
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskMemberAccountUnavailableError: No such account, or it is disabled or deleted.
            TaskMemberDuplicateError: The account already holds the role in the task.
            Exception: Whatever the database or the audit log raises, after a rollback,
                unchanged.
        """
        try:
            task_id, now = await self._lock(grant)
            account = (await member_directory.accounts(self._db, {request.user_id})).get(
                request.user_id
            )
            if account is None or not account.is_active or account.email is None:
                raise TaskMemberAccountUnavailableError
            if request.user_id in await self._memberships.holders(task_id, request.task_role):
                raise TaskMemberDuplicateError
            try:
                membership_id = await self._writes.add_active(
                    task_id, request.user_id, request.task_role, now
                )
            except IntegrityError:
                raise TaskMemberDuplicateError from None
            settled = await self._invitations.delete_matching(
                task_id, account.email, request.task_role
            )
            if settled is not None:
                await self._trace(task_id, settled, request.task_role, "added_by_search")
            self._events.record(
                "member.added",
                grant.principal,
                task_id=task_id,
                membership_id=membership_id,
                user_id=request.user_id,
                task_role=request.task_role,
                now=now,
            )
            if request.task_role == "reviewer":
                await self._reviews.reviewer_available(task_id, membership_id, joined=True)
            data = await self._row(task_id, membership_id)
            await self._db.commit()
            self._reviews.announce()
            return data
        except BaseException:
            await self._db.rollback()
            raise

    async def set_status(
        self, grant: AccessGrant, membership_id: uuid.UUID, status: str
    ) -> TaskMemberData:
        """Disable or enable one membership; the person's other roles stay as they are.

        Disabling calls the lapse handlers; enabling calls none. It takes no work back: a
        reviewer only gets the pending reviews nobody has. A status equal to the current one
        writes nothing.

        Raises:
            NotFoundError: The task or the membership is gone, removed or not the task's,
                or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskLastLeaderError: The row is the task's last active project leader.
            Exception: Whatever the database, the audit log or a handler raises, after a
                rollback.
        """
        try:
            task_id, now = await self._lock_member(grant, membership_id)
            row = await self._member(task_id, membership_id)
            if row.status == status:
                data = await self._row(task_id, membership_id)
                await self._db.rollback()
                return data
            if status == "disabled":
                await self._refuse_last_leader(task_id, row)
            if not await self._writes.set_status(task_id, membership_id, row.status, status, now):
                raise LookupError("a membership read under the task's lock was not changed")
            action: MemberAction = (
                "member.deactivated" if status == "disabled" else "member.activated"
            )
            self._record(action, grant, task_id, row, now)
            tell: list[AfterCommit] = [self._reviews.announce]
            if status == "disabled":
                tell = await self._lapse(task_id, row, "disabled", now)
            elif row.task_role == "reviewer":
                await self._reviews.reviewer_available(task_id, membership_id, joined=False)
            data = await self._row(task_id, membership_id)
            await self._db.commit()
            for each in tell:
                each()
            return data
        except BaseException:
            await self._db.rollback()
            raise

    async def remove(self, grant: AccessGrant, membership_id: uuid.UUID) -> None:
        """Remove one membership: the row is kept as removed and leaves every list.

        A removed reviewer's roster row is deleted; joining again starts without it. The
        lapse handlers are called in the same transaction.

        Raises:
            NotFoundError: The task or the membership is gone, already removed or not the
                task's, or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskLastLeaderError: The row is the task's last active project leader.
            Exception: Whatever the database, the audit log or a handler raises, after a
                rollback.
        """
        try:
            task_id, now = await self._lock_member(grant, membership_id)
            row = await self._member(task_id, membership_id)
            await self._refuse_last_leader(task_id, row)
            if not await self._writes.mark_removed(task_id, membership_id, now):
                raise LookupError("a membership read under the task's lock was not changed")
            self._record("member.removed", grant, task_id, row, now)
            if row.task_role == "reviewer":
                await self._rosters.delete_for(task_id, membership_id)
            tell = await self._lapse(task_id, row, "removed", now)
            await self._db.commit()
            for each in tell:
                each()
        except BaseException:
            await self._db.rollback()
            raise

    async def remove_invitation(self, grant: AccessGrant, invitation_id: uuid.UUID) -> None:
        """Delete one invitation of the task, expired or not; its link no longer works.

        Raises:
            NotFoundError: The task or the invitation is gone (accepted or removed) or not
                the task's, or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            task_id, _ = await self._lock(grant)
            removed = await self._invitations.delete(task_id, invitation_id)
            if removed is None:
                raise NotFoundError
            await self._trace(task_id, *removed, "removed")
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise

    async def _trace(
        self, task_id: uuid.UUID, token_hash: str, role: str, outcome: InvitationOutcome
    ) -> None:
        """Keep what became of the link of an invitation that has just been deleted."""
        await self._invitations.add_trace(
            TaskMemberInvitationTrace(
                token_hash=token_hash, task_id=task_id, task_role=role, outcome=outcome
            )
        )

    async def _lock(self, grant: AccessGrant) -> tuple[uuid.UUID, datetime]:
        """Lock the granted task for a member change and return it with the change's time."""
        if grant.task_id is None:
            raise ValueError("member management needs a task-scoped grant")
        now = self._clock()
        if not await self._writes.lock_task(grant.task_id, grant.principal.user_id, now):
            await explain_refusal(
                self._db,
                TaskRoleReader(),
                grant.principal,
                grant.task_id,
                allowed=TASK_STATUSES,
                refusal=NotFoundError,
            )
        return grant.task_id, now

    async def _lock_member(
        self, grant: AccessGrant, membership_id: uuid.UUID
    ) -> tuple[uuid.UUID, datetime]:
        """Lock the granted task, then the membership; return the task and the time after that."""
        task_id, _ = await self._lock(grant)
        await self._writes.lock_member(task_id, membership_id)
        return task_id, self._clock()

    async def _row(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> TaskMemberData:
        """Read one membership back as a member row, inside the change's transaction."""
        row = await self._member(task_id, membership_id)
        if row.user_id is None:
            raise LookupError("a membership names no account")
        account = (await member_directory.accounts(self._db, [row.user_id])).get(row.user_id)
        work = None
        if row.task_role == "reviewer":
            work = (await workload.TASK_WORKLOAD.open_work(self._db, task_id, {row.id}))[row.id]
        leaders = await self._memberships.active_count(task_id, "project_leader")
        return member_data(row, account, work, last_active_leader=is_last_leader(row, leaders))

    def _record(
        self,
        action: MemberAction,
        grant: AccessGrant,
        task_id: uuid.UUID,
        row: MemberRow,
        now: datetime,
    ) -> None:
        """Add the audit record of the change of ``row`` that has just been written."""
        if row.user_id is None:
            raise LookupError("a membership names no account")
        self._events.record(
            action,
            grant.principal,
            task_id=task_id,
            membership_id=row.id,
            user_id=row.user_id,
            task_role=_task_role(row.task_role),
            now=now,
        )

    async def _refuse_last_leader(self, task_id: uuid.UUID, row: MemberRow) -> None:
        if row.task_role != "project_leader" or row.status != "active":
            return
        if await self._memberships.active_count(task_id, "project_leader") <= 1:
            raise TaskLastLeaderError

    async def _lapse(
        self, task_id: uuid.UUID, row: MemberRow, kind: LapseKind, now: datetime
    ) -> list[AfterCommit]:
        """Call every lapse handler and return what they want done after the commit."""
        lapse = MembershipLapse(
            task_id=task_id,
            membership_id=row.id,
            task_role=_task_role(row.task_role),
            kind=kind,
            at=now,
        )
        wanted = [
            await handler.release(self._db, lapse)
            for handler in member_lapse.MEMBERSHIP_LAPSE_HANDLERS
        ]
        return [each for each in wanted if each is not None]


def _task_role(value: str) -> TaskRole:
    for role in TASK_ROLES:
        if role == value:
            return role
    raise ValueError("a stored task role is not one of the three")


def build_task_member_service(db: AsyncSession, *, mail_configured: bool) -> TaskMemberService:
    """Return the service over ``db``."""
    return TaskMemberService(db, mail_configured=mail_configured)


def get_task_member_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskMemberService:
    """FastAPI dependency: the service over the request's session and the mail setting."""
    settings: Settings = request.app.state.settings
    return build_task_member_service(db, mail_configured=settings.mail_configured())
