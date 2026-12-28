"""Accepting a task invitation with the code of its mail (spec 03-03 §成員管理, §邀請的期限與重寄).

``TaskInvitationAcceptanceService.accept`` only needs the signed-in caller. Whether the link still
works is judged first and for everyone alike: an invitation that is not there any more, was last
sent 7 days ago or longer, or whose task is archived is a dead link, whoever opens it. Only a link
that works is compared with the caller's current Email. Joining then happens under the task's lock:
the time is read again and the invitation is consumed first, by its ID, the code that was presented
and its age together, so one that expired, was sent again, removed or accepted since it was read
adds no one.

A dead link has two answers. Whoever already holds that role in that task, disabled or not, needs
to be told nothing and gets the same answer as someone whose Email was not invited; everyone else
learns that the link is no longer valid. Links that no longer work are known by their trace; a code
known nowhere is a dead link too. No answer says which task, which role, who sent it or why.

Joining adds one ``member.added`` record to the shared audit log, by the invited person. It belongs
to the moment the membership becomes active, not to the invitation being consumed: someone who
already held the role adds no record (spec 03-03 §成員異動的稽核). The membership, its record and
the link's trace are always written in one transaction, which this service owns. A new reviewer also
takes the reviews nobody has in it (``ReviewAssignment``); the answer does not say so.
"""

import enum
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.auth import Principal
from app.core.clock import Clock, utc_now
from app.core.db import get_db
from app.core.tokens import hash_token
from app.modules.task.invitation_validity import sent_after
from app.modules.task.models import TaskMemberInvitation, TaskMemberInvitationTrace
from app.modules.task.repository import (
    TaskInvitationRepository,
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
)
from app.modules.task.schemas import AssignableRole
from app.modules.task.service import member_directory
from app.modules.task.service.membership_events import MemberEventWriter
from app.modules.task.service.review_assignment import ReviewAssignment

__all__ = [
    "AcceptOutcome",
    "TaskInvitationAcceptanceService",
    "get_task_invitation_acceptance_service",
    "invited_role",
]


class AcceptOutcome(enum.Enum):
    """What came of presenting an invitation's code.

    Attributes:
        ACCEPTED: The caller accepted the invitation and holds the role.
        LINK_INVALID: The link no longer works and the caller does not hold its role.
        UNCHANGED: Nothing happened and there is nothing to say: the caller already holds the
            role, or the invitation is someone else's.
    """

    ACCEPTED = "accepted"
    LINK_INVALID = "link_invalid"
    UNCHANGED = "unchanged"


def invited_role(value: str) -> AssignableRole:
    """Return a stored invitation role, which its CHECK keeps to the assignable two."""
    return "reviewer" if value == "reviewer" else "annotator"


class TaskInvitationAcceptanceService:
    """Accepts task invitations; commits its own transactions.

    Args:
        db: The request's session.
        clock: The time; read once to judge the link and again under the task's lock, which is
            the moment that decides and that dates the membership.
        recorder: Writes the audit record; given by tests only, to let it fail.
    """

    def __init__(
        self, db: AsyncSession, *, clock: Clock = utc_now, recorder: AuditRecorder | None = None
    ) -> None:
        self._db = db
        self._clock = clock
        self._invitations = TaskInvitationRepository(db)
        self._memberships = TaskMembershipRepository(db)
        self._writes = TaskMemberWriteRepository(db)
        self._events = MemberEventWriter(db, recorder=recorder)
        self._reviews = ReviewAssignment(db)

    async def accept(self, principal: Principal, token: str) -> AcceptOutcome:
        """Accept the invitation of ``token`` for the caller, when it still works and is theirs.

        Args:
            principal: The signed-in caller.
            token: The link's invitation code.

        Returns:
            What came of it; only ``ACCEPTED`` changed anything.

        Raises:
            Exception: Whatever the database or the audit log raises, after a rollback,
                unchanged.
        """
        now, token_hash = self._clock(), hash_token(token)
        try:
            invitation = await self._invitations.find_by_token_hash(token_hash)
            if invitation is None:
                trace = await self._invitations.find_trace(token_hash)
                if trace is None:
                    return await self._unchanged(AcceptOutcome.LINK_INVALID)
                return await self._dead_link(principal, trace.task_id, trace.task_role)
            task_id, role = invitation.task_id, invitation.task_role
            if not await self._works(invitation, now):
                return await self._dead_link(principal, task_id, role)
            accounts = await member_directory.accounts(self._db, [principal.user_id])
            account = accounts.get(principal.user_id)
            if account is None or account.email != invitation.email:
                return await self._unchanged(AcceptOutcome.UNCHANGED)
            if not await self._join(principal, invitation, token_hash, now):
                await self._db.rollback()
                return await self._dead_link(principal, task_id, role)
            await self._db.commit()
            self._reviews.announce()
            return AcceptOutcome.ACCEPTED
        except BaseException:
            await self._db.rollback()
            raise

    async def _works(self, invitation: TaskMemberInvitation, now: datetime) -> bool:
        """Return whether the link is within its days and its task is open."""
        if (invitation.resent_at or invitation.created_at) <= sent_after(now):
            return False
        return await TaskRepository(self._db).find_for_archive(invitation.task_id) is not None

    async def _dead_link(
        self, principal: Principal, task_id: uuid.UUID, role: str
    ) -> AcceptOutcome:
        """Answer a link that no longer works, by whether the caller holds its role."""
        holders = await self._memberships.holders(task_id, invited_role(role))
        held = principal.user_id in holders
        return await self._unchanged(
            AcceptOutcome.UNCHANGED if held else AcceptOutcome.LINK_INVALID
        )

    async def _unchanged(self, outcome: AcceptOutcome) -> AcceptOutcome:
        """End the reads and return ``outcome``."""
        await self._db.rollback()
        return outcome

    async def _join(
        self, principal: Principal, invitation: TaskMemberInvitation, token_hash: str, now: datetime
    ) -> bool:
        """Consume the invitation under the task's lock and make the caller a member.

        Returns:
            ``False`` when the task was archived, or the invitation expired, was sent
            again, removed or accepted since it was read; the caller of this method then rolls back.
        """
        task_id, role = invitation.task_id, invited_role(invitation.task_role)
        if not await self._writes.lock_task(task_id, None, now):
            return False
        # The wait for the lock may have crossed the deadline: joining counts, not asking to.
        now = self._clock()
        if not await self._invitations.consume(task_id, invitation.id, token_hash, sent_after(now)):
            return False
        await self._invitations.add_trace(
            TaskMemberInvitationTrace(
                token_hash=token_hash, task_id=task_id, task_role=role, outcome="accepted"
            )
        )
        if principal.user_id not in await self._memberships.holders(task_id, role):
            membership_id = await self._writes.add_active(task_id, principal.user_id, role, now)
            self._events.record(
                "member.added",
                principal,
                task_id=task_id,
                membership_id=membership_id,
                user_id=principal.user_id,
                task_role=role,
                now=now,
            )
            if role == "reviewer":
                await self._reviews.reviewer_available(task_id, membership_id, joined=True)
        return True


def get_task_invitation_acceptance_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskInvitationAcceptanceService:
    """FastAPI dependency: the service over the request's session."""
    return TaskInvitationAcceptanceService(db)
