"""Task-membership reads of the task module (repository layer; B1, B4, B5).

``active_membership`` is the one place the SQL condition of an effective membership is
written: the row is ``active`` and its task is not archived. Task-scoped authorization, the
per-task cell report and the task list's scope all filter through it, so a removed
membership or an archived task is invisible everywhere at once (task-layer-authz design
D3). The member list reads one page of memberships and pending invitations together,
project leaders first; whether an invitation has expired is worked out in that read, from the
moment the caller gives. Nothing here commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import (
    ColumnElement,
    String,
    Uuid,
    and_,
    case,
    cast,
    exists,
    func,
    literal,
    null,
    select,
    union_all,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import UtcDateTime
from app.core.permissions import TASK_ROLES, TaskRole
from app.modules.task.answer_lock_rules import OtherRole
from app.modules.task.models import Task, TaskMemberInvitation, TaskMembership
from app.modules.task.repository.invitations import LAST_SENT_AT

__all__ = ["MemberPage", "MemberRow", "TaskMembershipRepository", "active_membership"]


@dataclass(frozen=True)
class MemberRow:
    """One row of the member list: a membership that is not removed, or an invitation.

    Attributes:
        kind: ``membership`` or ``invitation``.
        id: The membership's or the invitation's ID.
        user_id: The member's account; ``None`` for an invitation.
        email: The invited Email; ``None`` for a membership.
        task_role: The task role.
        status: The membership status, or ``invited`` or ``invitation_expired``.
        joined_at: When the membership began or the invitation was first sent (UTC).
        last_activity_at: When the member last worked in the task, or ``None``.
    """

    kind: str
    id: uuid.UUID
    user_id: uuid.UUID | None
    email: str | None
    task_role: str
    status: str
    joined_at: datetime
    last_activity_at: datetime | None


@dataclass(frozen=True)
class MemberPage:
    """One page of the member list and the whole list's size.

    Attributes:
        rows: The page's rows, in list order.
        total: How many rows the whole list has.
    """

    rows: list[MemberRow]
    total: int


def active_membership(user_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition that a ``task_membership`` row is the user's effective one.

    The row belongs to ``user_id``, its ``membership_status`` is ``active`` (invited,
    disabled and removed rows are not), and an ``EXISTS`` subquery confirms that its task
    is not archived. A membership of a task that does not exist cannot match either.

    Args:
        user_id: The account whose memberships are wanted.

    Returns:
        A SQL boolean expression over ``TaskMembership`` for a ``WHERE`` clause.
    """
    # Only the membership comes from outside: a statement may select from the tasks as well.
    task_is_open = (
        exists()
        .where(Task.id == TaskMembership.task_id, Task.archived_at.is_(None))
        .correlate(TaskMembership)
    )
    return and_(
        TaskMembership.user_id == user_id,
        TaskMembership.membership_status == "active",
        task_is_open,
    )


class TaskMembershipRepository:
    """Reads ``task_membership``, locking rows only on request; never writes and never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def active_role_rows(
        self, task_ids: Collection[uuid.UUID], user_id: uuid.UUID
    ) -> list[tuple[uuid.UUID, TaskRole]]:
        """Return the user's effective ``(task_id, task_role)`` rows in the given tasks.

        One ``SELECT`` with ``active_membership``. A stored role that is not one of the
        three task roles is left out rather than passed on. The caller bounds the size of
        ``task_ids``; an empty collection still issues the query, so callers skip it.

        Args:
            task_ids: The tasks to read.
            user_id: The account whose roles are wanted.

        Returns:
            One pair per effective membership row, in no particular order.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            select(TaskMembership.task_id, TaskMembership.task_role).where(
                TaskMembership.task_id.in_(task_ids),
                active_membership(user_id),
            )
        )
        return [(task_id, role) for task_id, role in result.tuples() if role in TASK_ROLES]

    async def page_members(
        self, task_id: uuid.UUID, limit: int, offset: int, sent_after: datetime
    ) -> MemberPage:
        """Return one page of the task's member list and its total size.

        Memberships that are not removed and pending invitations, in one ``UNION ALL``:
        project leaders first, then by when the row began, then by ID.

        Args:
            task_id: The task.
            limit: The page size.
            offset: The rows to skip.
            sent_after: An invitation last sent at or before this moment has expired.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        memberships = select(
            literal("membership", String).label("kind"),
            TaskMembership.id.label("id"),
            TaskMembership.user_id.label("user_id"),
            cast(null(), String(254)).label("email"),
            TaskMembership.task_role.label("task_role"),
            TaskMembership.membership_status.label("status"),
            TaskMembership.created_at.label("joined_at"),
            TaskMembership.last_activity_at.label("last_activity_at"),
        ).where(TaskMembership.task_id == task_id, TaskMembership.membership_status != "removed")
        invitations = select(
            literal("invitation", String),
            TaskMemberInvitation.id,
            cast(null(), Uuid),
            TaskMemberInvitation.email,
            TaskMemberInvitation.task_role,
            case((LAST_SENT_AT > sent_after, "invited"), else_="invitation_expired"),
            TaskMemberInvitation.created_at,
            cast(null(), UtcDateTime),
        ).where(TaskMemberInvitation.task_id == task_id)
        members = union_all(memberships, invitations).subquery()
        total = await self._session.scalar(select(func.count()).select_from(members))
        result = await self._session.execute(
            select(members)
            .order_by(
                case((members.c.task_role == "project_leader", 0), else_=1),
                members.c.joined_at,
                members.c.id,
            )
            .limit(limit)
            .offset(offset)
        )
        rows = [
            MemberRow(
                kind=row.kind,
                id=row.id,
                user_id=row.user_id,
                email=row.email,
                task_role=row.task_role,
                status=row.status,
                joined_at=row.joined_at,
                last_activity_at=row.last_activity_at,
            )
            for row in result
        ]
        return MemberPage(rows=rows, total=total or 0)

    async def active_count(self, task_id: uuid.UUID, task_role: TaskRole) -> int:
        """Return how many active memberships of ``task_role`` the task has.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        count = await self._session.scalar(
            select(func.count())
            .select_from(TaskMembership)
            .where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == task_role,
                TaskMembership.membership_status == "active",
            )
        )
        return count or 0

    async def active_id(
        self, task_id: uuid.UUID, user_id: uuid.UUID, task_role: TaskRole
    ) -> uuid.UUID | None:
        """Return the user's effective membership of ``task_role`` in the task, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._session.scalar(
            select(TaskMembership.id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == task_role,
                active_membership(user_id),
            )
        )

    async def other_roles(
        self, task_id: uuid.UUID, user_id: uuid.UUID, *, for_update: bool
    ) -> list[OtherRole]:
        """Return the reviewer and project-leader roles the account has or had in the task.

        Disabled and removed ones are included, an invitation is not.

        Args:
            task_id: The task.
            user_id: The account.
            for_update: Whether to lock the rows until the transaction ends, in the order of their
                ids. The lock is ``FOR NO KEY UPDATE``: it holds back whoever disables or
                removes a role, but not new rows whose foreign key points at the member. What
                is returned is then what they hold once locked. SQLite has no row locks; there
                the caller has written already and holds the write lock.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        statement = (
            select(TaskMembership.membership_status, TaskMembership.updated_at)
            .where(
                TaskMembership.task_id == task_id,
                TaskMembership.user_id == user_id,
                TaskMembership.task_role != "annotator",
                TaskMembership.membership_status != "invited",
            )
            .order_by(TaskMembership.id)
        )
        if for_update:
            statement = statement.with_for_update(key_share=True)
        rows = await self._session.execute(statement)
        return [OtherRole(status, changed_at) for status, changed_at in rows]

    async def active_ids(self, task_id: uuid.UUID, task_role: TaskRole) -> tuple[uuid.UUID, ...]:
        """Return the task's active memberships of ``task_role``, in member-list order.

        That is by when the membership was created, then by ID, as ``page_members`` orders
        them. The platform account is not looked at.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.scalars(
            select(TaskMembership.id)
            .where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == task_role,
                TaskMembership.membership_status == "active",
            )
            .order_by(TaskMembership.created_at, TaskMembership.id)
        )
        return tuple(result)

    async def holders(self, task_id: uuid.UUID, task_role: TaskRole) -> frozenset[uuid.UUID]:
        """Return the accounts holding ``task_role`` in the task, in any status but removed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.scalars(
            select(TaskMembership.user_id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == task_role,
                TaskMembership.membership_status != "removed",
            )
        )
        return frozenset(result)

    async def active_task_counts(self, user_ids: Collection[uuid.UUID]) -> Mapping[uuid.UUID, int]:
        """Return each account's number of ongoing tasks it is an active member of.

        A task counts once however many roles the account holds in it, and only while
        it is open and not completed; an account with none is left out.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        if not user_ids:
            return {}
        result = await self._session.execute(
            select(TaskMembership.user_id, func.count(func.distinct(TaskMembership.task_id)))
            .join(Task, Task.id == TaskMembership.task_id)
            .where(
                TaskMembership.user_id.in_(list(user_ids)),
                TaskMembership.membership_status == "active",
                Task.archived_at.is_(None),
                Task.status != "completed",
            )
            .group_by(TaskMembership.user_id)
        )
        return {user_id: int(count) for user_id, count in result.tuples()}

    async def find_member(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> MemberRow | None:
        """Return one membership of the task that is not removed, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.scalar(
            select(TaskMembership)
            .where(
                TaskMembership.id == membership_id,
                TaskMembership.task_id == task_id,
                TaskMembership.membership_status != "removed",
            )
            .execution_options(populate_existing=True)
        )
        if found is None:
            return None
        return MemberRow(
            kind="membership",
            id=found.id,
            user_id=found.user_id,
            email=None,
            task_role=found.task_role,
            status=found.membership_status,
            joined_at=found.created_at,
            last_activity_at=found.last_activity_at,
        )

    async def held_roles(self, user_id: uuid.UUID) -> frozenset[TaskRole]:
        """Return the distinct task roles the account holds effectively in any task.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        stored = set(
            await self._session.scalars(
                select(TaskMembership.task_role).where(active_membership(user_id)).distinct()
            )
        )
        return frozenset(role for role in TASK_ROLES if role in stored)
