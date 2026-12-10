"""Reading an account's effective task roles (service layer; task-layer-authz design D1, D3).

``TaskRoleReader`` implements ``app.core.authz.TaskMembershipReader``; ``app.main`` puts one
instance in ``app.state.task_membership_reader`` for step 2 of task-scoped authorization,
so ``app.core`` never imports this module. ``active_roles_by_task`` reads one page of tasks
with the same query, for callers that decide per task (a task list's "can view detail").
Nothing is cached: a changed membership takes effect on the next read (security-agent-rules
S3).
"""

import uuid
from collections.abc import Collection, Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.repository import TaskMembershipRepository

__all__ = ["MAX_TASK_IDS", "TaskRoleReader"]

MAX_TASK_IDS = 100
"""Most tasks one batch read accepts: one page of the task list (spec 03-01 §排序與分頁)."""


class TaskRoleReader:
    """Reads effective task roles; stateless, so one instance serves every request.

    A role is effective only when its membership is ``active`` and its task is not
    archived; invited, disabled and removed memberships, archived tasks, other tasks and
    tasks that do not exist all give no role. Both methods only read with the session they
    are given and never commit. A database failure is passed on unchanged, never turned
    into "no role" (design D4).
    """

    async def active_roles(
        self, db: AsyncSession, task_id: uuid.UUID, user_id: uuid.UUID
    ) -> frozenset[TaskRole]:
        """Return the user's effective roles in one task, with one query.

        Args:
            db: The request's session; only read.
            task_id: The task.
            user_id: The account.

        Returns:
            The effective roles; an empty set when there is none.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
        """
        roles = await self.active_roles_by_task(db, (task_id,), user_id)
        return roles[task_id]

    async def active_roles_by_task(
        self, db: AsyncSession, task_ids: Collection[uuid.UUID], user_id: uuid.UUID
    ) -> Mapping[uuid.UUID, frozenset[TaskRole]]:
        """Return the user's effective roles in each of up to ``MAX_TASK_IDS`` tasks.

        One query for the whole batch; an empty batch issues none.

        Args:
            db: The request's session; only read.
            task_ids: The tasks, at most ``MAX_TASK_IDS`` distinct ones.
            user_id: The account.

        Returns:
            Every given task mapped to its effective roles; a task without one maps to an
            empty set.

        Raises:
            ValueError: More than ``MAX_TASK_IDS`` tasks were given, a caller's
                programming error; nothing is read.
            sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
        """
        wanted = frozenset(task_ids)
        if len(wanted) > MAX_TASK_IDS:
            raise ValueError(f"at most {MAX_TASK_IDS} tasks can be read at once")
        if not wanted:
            return {}
        found: dict[uuid.UUID, set[TaskRole]] = {task_id: set() for task_id in wanted}
        rows = await TaskMembershipRepository(db).active_role_rows(wanted, user_id)
        for task_id, role in rows:
            found[task_id].add(role)
        return {task_id: frozenset(roles) for task_id, roles in found.items()}
