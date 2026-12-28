"""Recording a change of a task's member in the shared audit log (spec 03-03 §成員異動的稽核).

``MemberEventWriter.record`` is the one place that turns a member change into an audit entry.
Member management calls it when someone is added, disabled, enabled or removed, accepting an
invitation when the invited person became a member. The caller holds the task's lock and has
changed the membership; it commits both together, and a record that cannot be written makes
the change fail as a whole.

The target is the membership, not the account: someone removed and added again holds another
membership. The entry names the account and the role by identifier only, never a name, an
Email or a reason (spec 03-03 §成員異動的稽核; Hard Rule 6).
"""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.auth import Principal
from app.core.permissions import TaskRole

__all__ = ["MemberAction", "MemberEventWriter"]

MemberAction = Literal["member.added", "member.deactivated", "member.activated", "member.removed"]
"""The registered audit actions of a member change."""


class MemberEventWriter:
    """Adds the audit record of a member change to the caller's transaction.

    Args:
        db: The change's session; added to, never flushed, committed or rolled back.
        recorder: Writes the record. Given by tests only, to let it fail; when omitted, each
            call builds one that records the time of its own change.
    """

    def __init__(self, db: AsyncSession, *, recorder: AuditRecorder | None = None) -> None:
        self._db = db
        self._recorder = recorder

    def record(
        self,
        action: MemberAction,
        principal: Principal,
        *,
        task_id: uuid.UUID,
        membership_id: uuid.UUID,
        user_id: uuid.UUID,
        task_role: TaskRole,
        now: datetime,
    ) -> None:
        """Add one record of a member change that has just been written.

        Args:
            action: What happened to the member.
            principal: Who did it; the invited person when an invitation is accepted.
            task_id: The task, locked by the caller.
            membership_id: The changed membership.
            user_id: The member's account.
            task_role: The role the membership holds.
            now: The time of the change.

        Raises:
            AuditEntryError: The entry does not match its registration; a server fault, the
                caller rolls back and passes it on.
        """
        recorder = self._recorder or AuditRecorder(clock=lambda: now)
        recorder.record(
            self._db,
            AuditEntry(
                action=action,
                target_type="task_membership",
                target_id=str(membership_id),
                actor=AuditActor.user(principal.user_id, principal.role),
                task_id=task_id,
                details={"user_id": str(user_id), "task_role": task_role},
            ),
        )
