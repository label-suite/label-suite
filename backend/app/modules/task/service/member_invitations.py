"""Inviting an Email to a task and sending an invitation again.

Spec 03-03 §成員管理, §邀請的期限與重寄; invitation-expiry design D1.

``TaskMemberInvitationService`` runs after ``require_permission(task.members.manage)`` has granted
the request. A mail that cannot go out must change nothing, so it sends first and writes second,
the same documented exception to backend-agent-rules B4 as the account module's set-password mail:
the checks read and end their transaction, the mail is sent once with ``MailService.send_now`` (no
retry) while no transaction is open, and only a mail that went out opens a new transaction. That
one locks the task, checks again what may have changed meanwhile, and records the hash of the link
code: on a new row for a first invitation, in place of the earlier code for one sent again.

A link that was sent but never took effect leaves a trace: the mail counted as not sent and may
arrive after all, or the second check refused. So someone who is in the task by then and opens it
is not told that the link is invalid. A database that cannot be written after a sent mail leaves
not even that; the link then answers as an unknown one, and sending again makes up for it.

The Email is normalised the way account Emails are, and is never echoed in an error. Sending
writes no audit record (spec 03-03 §成員異動的稽核 第 4 條). Accepting an invitation is
``invitation_acceptance``. Time comes from the injected clock.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, email_has_valid_shape, normalize_email
from app.core.errors import AppError, NotFoundError
from app.core.schemas import ErrorDetail
from app.core.tokens import hash_token, new_opaque_token
from app.mail import MailService, OutcomeStatus
from app.modules.task.errors import (
    TaskMemberDuplicateError,
    TaskMemberInvalidError,
    TaskMemberInvitationNotSentError,
    TaskMemberInvitationUnavailableError,
)
from app.modules.task.models import (
    InvitationOutcome,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
)
from app.modules.task.repository import (
    TaskInvitationRepository,
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
)
from app.modules.task.schemas import AssignableRole, TaskMemberData, TaskMemberInvitationCreate
from app.modules.task.service import member_directory
from app.modules.task.service.invitation_acceptance import invited_role
from app.modules.task.service.invitation_mail import TaskInvitationMailComposer
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.statuses import TASK_STATUSES
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "TaskMemberInvitationService",
    "build_task_member_invitation_service",
    "get_task_member_invitation_service",
]


def _normalized(raw: str) -> str:
    """Return the normalised Email, or raise the member error naming only the field."""
    try:
        email = normalize_email(raw)
    except EmailTooLongError:
        email = ""
    if not email_has_valid_shape(email):
        details: list[ErrorDetail] = problem_details([CreateProblem(("email",), "invalid_email")])
        raise TaskMemberInvalidError(errors=details)
    return email


def _task_of(grant: AccessGrant) -> uuid.UUID:
    if grant.task_id is None:
        raise ValueError("an invitation needs a task-scoped grant")
    return grant.task_id


@dataclass(frozen=True)
class _Link:
    """The link of a mail; its code is only in the mail, never here."""

    task_id: uuid.UUID
    role: AssignableRole
    token_hash: str

    def trace(self, outcome: InvitationOutcome) -> TaskMemberInvitationTrace:
        return TaskMemberInvitationTrace(
            token_hash=self.token_hash, task_id=self.task_id, task_role=self.role, outcome=outcome
        )


class TaskMemberInvitationService:
    """Sends task invitations; commits its own transactions.

    Args:
        db: The request's session.
        mail: Sends the invitation once, now.
        composer: Builds the mail and its link; ``None`` when no mail is configured.
        mail_configured: Whether the deployment has a mail service.
        clock: The time an invitation was sent; read once, after its mail went out.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        mail: MailService,
        composer: TaskInvitationMailComposer | None,
        mail_configured: bool,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._mail = mail
        self._composer = composer
        self._mail_configured = mail_configured
        self._clock = clock
        self._invitations = TaskInvitationRepository(db)
        self._memberships = TaskMembershipRepository(db)
        self._writes = TaskMemberWriteRepository(db)

    async def invite(
        self, grant: AccessGrant, request: TaskMemberInvitationCreate
    ) -> TaskMemberData:
        """Send an invitation to ``request.email`` for a role, then record it.

        Args:
            grant: The ``task.members.manage`` grant of the task-scoped request.
            request: The Email as typed and the role.

        Returns:
            The pending invitation as a member row; never the link code.

        Side effects:
            Ends the read transaction, sends one mail, then commits one invitation row, or the
            trace of a link that never took effect.

        Raises:
            TaskMemberInvalidError: The Email is malformed or too long; nothing is sent.
            TaskMemberInvitationUnavailableError: No mail service is configured.
            TaskMemberDuplicateError: The Email already has an invitation for the role, expired
                or not, or its account holds the role in the task (before or after sending).
            TaskMemberInvitationNotSentError: The mail did not go out; no invitation is added.
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
        """
        task_id, role = _task_of(grant), request.task_role
        email = _normalized(request.email)
        composer = self._available()
        try:
            task = await TaskRepository(self._db).find_detail(task_id)
            if task is None:
                raise NotFoundError
            if await self._taken(task_id, email, role):
                raise TaskMemberDuplicateError
            task_name = task.name
        finally:
            await self._db.rollback()
        link = await self._send(composer, email, task_name, task_id, role)
        now = self._clock()
        try:
            await self._lock(grant, link, now)
            # Someone may have invited or added the same person while the mail went out.
            if await self._taken(task_id, email, role):
                await self._never_worked(link)
                raise TaskMemberDuplicateError
            invitation = TaskMemberInvitation(
                id=uuid.uuid4(),
                task_id=task_id,
                email=email,
                task_role=role,
                token_hash=link.token_hash,
                invited_by_user_id=grant.principal.user_id,
                created_at=now,
            )
            await self._invitations.add(invitation)
            data = await self._row(task_id, invitation.id)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        return data

    async def resend(self, grant: AccessGrant, invitation_id: uuid.UUID) -> TaskMemberData:
        """Send one invitation of the task again, expired or not; earlier links stop working.

        Whether the invited Email already belongs to a member is neither checked nor told.

        Args:
            grant: The ``task.members.manage`` grant of the task-scoped request.
            invitation_id: The invitation.

        Returns:
            The invitation as a member row, valid from now; never the link code.

        Side effects:
            Ends the read transaction, sends one mail, then commits the new link and the trace of
            the one it replaces, or the trace of a link that never took effect.

        Raises:
            TaskMemberInvitationUnavailableError: No mail service is configured.
            NotFoundError: The task is gone or archived, the caller lost every role, or the
                invitation is not the task's or was accepted, removed or settled (before or
                after sending).
            TaskMemberInvitationNotSentError: The mail did not go out; the invitation and its
                earlier link are as before.
            PermissionDeniedError: The caller is no longer the task's project leader.
        """
        task_id = _task_of(grant)
        composer = self._available()
        try:
            task = await TaskRepository(self._db).find_detail(task_id)
            sent = await self._invitations.find(task_id, invitation_id)
            if task is None or sent is None:
                raise NotFoundError
            task_name, email, role = task.name, sent.email, invited_role(sent.task_role)
        finally:
            await self._db.rollback()
        link = await self._send(composer, email, task_name, task_id, role)
        now = self._clock()
        try:
            await self._lock(grant, link, now)
            current = await self._invitations.find(task_id, invitation_id)
            if current is None:
                await self._never_worked(link)
                raise NotFoundError
            replaced = _Link(task_id, role, current.token_hash)
            await self._invitations.add_trace(replaced.trace("resent"))
            await self._invitations.replace_token(task_id, invitation_id, link.token_hash, now)
            data = await self._row(task_id, invitation_id)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        return data

    def _available(self) -> TaskInvitationMailComposer:
        """Return the composer, or refuse when the deployment cannot send mail."""
        if not self._mail_configured or self._composer is None:
            raise TaskMemberInvitationUnavailableError
        return self._composer

    async def _taken(self, task_id: uuid.UUID, email: str, role: AssignableRole) -> bool:
        """Whether ``email`` is already invited for the role, or its account holds it."""
        if await self._invitations.pending_exists(task_id, email, role):
            return True
        account = await member_directory.by_email(self._db, email)
        return account is not None and account.id in await self._memberships.holders(task_id, role)

    async def _send(
        self,
        composer: TaskInvitationMailComposer,
        email: str,
        task_name: str,
        task_id: uuid.UUID,
        role: AssignableRole,
    ) -> _Link:
        """Send one mail with a new code; no transaction may be open.

        A failure may be a timeout of a mail that still arrives, so its link leaves a trace.
        """
        token = new_opaque_token()
        link = _Link(task_id, role, hash_token(token))
        mail = composer.invitation(email, task_name, role, composer.link_for(token))
        outcome = await self._mail.send_now(mail)
        if outcome.status is OutcomeStatus.FAILED:
            await self._never_worked(link)
            raise TaskMemberInvitationNotSentError
        if outcome.status is OutcomeStatus.NOT_CONFIGURED:
            raise TaskMemberInvitationUnavailableError
        return link

    async def _lock(self, grant: AccessGrant, link: _Link, now: datetime) -> None:
        """Lock the open task for its leader, or refuse and leave a trace of ``link``."""
        if await self._writes.lock_task(link.task_id, grant.principal.user_id, now):
            return
        try:
            await explain_refusal(
                self._db,
                TaskRoleReader(),
                grant.principal,
                link.task_id,
                allowed=TASK_STATUSES,
                refusal=NotFoundError,
            )
        except AppError:
            await self._db.rollback()
            await self._never_worked(link)
            raise

    async def _never_worked(self, link: _Link) -> None:
        """Commit the trace of a link that was sent and never took effect."""
        await self._invitations.add_trace(link.trace("not_recorded"))
        await self._db.commit()

    async def _row(self, task_id: uuid.UUID, invitation_id: uuid.UUID) -> TaskMemberData:
        """Read back an invitation that has just been sent, inside its transaction."""
        stored = await self._invitations.find(task_id, invitation_id)
        if stored is None:
            raise LookupError("the recorded invitation cannot be read back")
        return TaskMemberData.model_validate(
            {
                "kind": "invitation",
                "id": stored.id,
                "name": None,
                "deleted_code": None,
                "email": stored.email,
                "task_role": stored.task_role,
                "status": "invited",
                "review_load": None,
                "joined_at": stored.created_at,
                "last_activity_at": None,
                "last_active_leader": False,
            }
        )


def build_task_member_invitation_service(
    db: AsyncSession, settings: Settings, mail: MailService
) -> TaskMemberInvitationService:
    """Return the service over ``db``, the deployment's settings and its mail service."""
    base = settings.public_base_url
    return TaskMemberInvitationService(
        db,
        mail=mail,
        composer=None if base is None else TaskInvitationMailComposer(base),
        mail_configured=settings.mail_configured(),
    )


def get_task_member_invitation_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskMemberInvitationService:
    """FastAPI dependency: the service over the request's session and the mail service."""
    settings: Settings = request.app.state.settings
    return build_task_member_invitation_service(db, settings, request.app.state.mail_service)
