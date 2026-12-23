"""Inviting an Email to a task and accepting the invitation.

Spec 03-03 §成員管理; design D9; clarification Q6.

``TaskMemberInvitationService.invite`` runs after ``require_permission(task.members.manage)``
has granted the request. A mail that cannot go out must write nothing, so it sends first
and writes second, the same documented exception to backend-agent-rules B4 as the account
module's set-password mail: the checks read and end their transaction, the mail is sent
once with ``MailService.send_now`` (no retry) while no transaction is open, and only a
mail that went out opens a new transaction that locks the task and records the invitation,
keeping only the hash of the link code. A write that fails after a sent mail leaves a link
that does not open; that is the accepted cost. The Email is normalised the way account
Emails are, and is never echoed in an error.

``accept`` only needs the signed-in caller: the invitation is accepted when the caller's
current Email equals the invited one and the task is open; then, under the task's lock,
the invitation is consumed first (one removed or accepted meanwhile consumes nothing and
the answer is ``False``) and the caller becomes an active member with the role unless
they already hold it. Every other case answers ``False`` and changes nothing, and neither
answer names the task. Time comes from the injected clock.

Accepting adds one ``member.added`` record to the shared audit log, by the invited person. It
belongs to the moment the membership becomes active, not to the invitation being consumed:
someone who already held the role adds no record, and neither does sending, resending, removing
or an expired invitation (spec 03-03 §成員異動的稽核). The membership and its record are always
written in one transaction.
"""

import uuid
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, email_has_valid_shape, normalize_email
from app.core.errors import NotFoundError
from app.core.schemas import ErrorDetail
from app.core.tokens import hash_token, new_opaque_token
from app.mail import MailService, OutcomeStatus
from app.modules.task.errors import (
    TaskMemberDuplicateError,
    TaskMemberInvalidError,
    TaskMemberInvitationNotSentError,
    TaskMemberInvitationUnavailableError,
)
from app.modules.task.models import TaskMemberInvitation
from app.modules.task.repository import (
    TaskInvitationRepository,
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
)
from app.modules.task.schemas import AssignableRole, TaskMemberData, TaskMemberInvitationCreate
from app.modules.task.service import member_directory
from app.modules.task.service.invitation_mail import TaskInvitationMailComposer
from app.modules.task.service.membership_events import MemberEventWriter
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


def _role(value: str) -> AssignableRole:
    """Return a stored invitation role, which its CHECK keeps to the assignable two."""
    return "reviewer" if value == "reviewer" else "annotator"


class TaskMemberInvitationService:
    """Sends task invitations; commits its own transactions.

    Args:
        db: The request's session.
        mail: Sends the invitation once, now.
        composer: Builds the mail and its link; ``None`` when no mail is configured.
        mail_configured: Whether the deployment has a mail service.
        clock: The time of an invitation; read once per invitation.
        recorder: Writes the audit record; given by tests only, to let it fail.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        mail: MailService,
        composer: TaskInvitationMailComposer | None,
        mail_configured: bool,
        clock: Clock = utc_now,
        recorder: AuditRecorder | None = None,
    ) -> None:
        self._db = db
        self._mail = mail
        self._composer = composer
        self._mail_configured = mail_configured
        self._clock = clock
        self._invitations = TaskInvitationRepository(db)
        self._memberships = TaskMembershipRepository(db)
        self._writes = TaskMemberWriteRepository(db)
        self._events = MemberEventWriter(db, recorder=recorder)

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
            Ends the read transaction, sends one mail, then commits one invitation row.

        Raises:
            TaskMemberInvalidError: The Email is malformed or too long; nothing is sent.
            TaskMemberInvitationUnavailableError: No mail service is configured.
            TaskMemberDuplicateError: The Email already has a pending invitation for the
                role, or its account holds the role in the task (before or after sending).
            TaskMemberInvitationNotSentError: The mail did not go out; nothing is written.
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller is no longer the task's project leader.
        """
        if grant.task_id is None:
            raise ValueError("an invitation needs a task-scoped grant")
        task_id, role = grant.task_id, request.task_role
        email = _normalized(request.email)
        if not self._mail_configured or self._composer is None:
            raise TaskMemberInvitationUnavailableError
        task_name = await self._checked(task_id, email, role)
        # Send before writing: the 06-01 exception row of backend-agent-rules.mdx B4. The
        # read transaction ends here, so no lock is held while the mail goes out.
        await self._db.rollback()
        token = new_opaque_token()
        link = self._composer.link_for(token)
        outcome = await self._mail.send_now(self._composer.invitation(email, task_name, role, link))
        if outcome.status is OutcomeStatus.FAILED:
            raise TaskMemberInvitationNotSentError
        if outcome.status is OutcomeStatus.NOT_CONFIGURED:
            raise TaskMemberInvitationUnavailableError
        return await self._record(task_id, grant, email, role, token)

    async def accept(self, principal: Principal, token: str) -> bool:
        """Accept the invitation of ``token`` for the caller, when it is theirs.

        Args:
            principal: The signed-in caller.
            token: The link's invitation code.

        Returns:
            Whether the invitation was accepted; ``False`` changes nothing.

        Raises:
            Exception: Whatever the database or the audit log raises, after a rollback,
                unchanged.
        """
        try:
            invitation = await self._invitations.find_by_token_hash(hash_token(token))
            if invitation is None:
                await self._db.rollback()
                return False
            accounts = await member_directory.accounts(self._db, [principal.user_id])
            account = accounts.get(principal.user_id)
            if account is None or account.email != invitation.email:
                await self._db.rollback()
                return False
            task_id, role, invitation_id = invitation.task_id, invitation.task_role, invitation.id
            now = self._clock()
            if not await self._writes.lock_task(task_id, None, now):
                await self._db.rollback()
                return False
            # Consume the invitation under the lock: one removed or accepted since it was
            # read deletes nothing, and then nothing is added.
            if not await self._invitations.delete(task_id, invitation_id):
                await self._db.rollback()
                return False
            if principal.user_id not in await self._memberships.holders(task_id, _role(role)):
                membership_id = await self._writes.add_active(
                    task_id, principal.user_id, _role(role), now
                )
                self._events.record(
                    "member.added",
                    principal,
                    task_id=task_id,
                    membership_id=membership_id,
                    user_id=principal.user_id,
                    task_role=_role(role),
                    now=now,
                )
            await self._db.commit()
            return True
        except BaseException:
            await self._db.rollback()
            raise

    async def _checked(self, task_id: uuid.UUID, email: str, role: AssignableRole) -> str:
        """Refuse a duplicate and return the open task's name; reads only."""
        try:
            task = await TaskRepository(self._db).find_detail(task_id)
            if task is None:
                raise NotFoundError
            if await self._invitations.pending_exists(task_id, email, role):
                raise TaskMemberDuplicateError
            account = await member_directory.by_email(self._db, email)
            holders = await self._memberships.holders(task_id, role)
            if account is not None and account.id in holders:
                raise TaskMemberDuplicateError
            return task.name
        except BaseException:
            await self._db.rollback()
            raise

    async def _record(
        self, task_id: uuid.UUID, grant: AccessGrant, email: str, role: str, token: str
    ) -> TaskMemberData:
        """Lock the task, record the sent invitation and read it back; commit last."""
        now = self._clock()
        invitation = TaskMemberInvitation(
            id=uuid.uuid4(),
            task_id=task_id,
            email=email,
            task_role=role,
            token_hash=hash_token(token),
            invited_by_user_id=grant.principal.user_id,
            created_at=now,
        )
        try:
            if not await self._writes.lock_task(task_id, grant.principal.user_id, now):
                await explain_refusal(
                    self._db,
                    TaskRoleReader(),
                    grant.principal,
                    task_id,
                    allowed=TASK_STATUSES,
                    refusal=NotFoundError,
                )
            try:
                await self._invitations.add(invitation)
            except IntegrityError:
                raise TaskMemberDuplicateError from None
            stored = await self._invitations.find(task_id, invitation.id)
            if stored is None:
                raise LookupError("the recorded invitation cannot be read back")
            data = TaskMemberData.model_validate(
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
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        return data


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
