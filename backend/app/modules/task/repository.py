"""Data access of the task module (repository layer; backend-agent-rules B1, B4, B5).

``active_membership`` is the one place the SQL condition of an effective membership is
written: the row is ``active`` and its task is not archived. Task-scoped authorization, the
per-task cell report and the task list's scope all filter through it, so a removed
membership or an archived task is invisible everywhere at once (task-layer-authz design
D3). Nothing here commits: the caller owns the transaction.

``TaskRepository.page`` reads one page of the task list. Whether a task has an output type
is "the ``outputs`` subtree, as text, contains ``"key"``": a key is lower-case letters and
underscores, so the quotes keep ``single_label`` from matching ``multi_label``, and the
test is the same SQL on SQLite and PostgreSQL even though their subtree text differs
(task-list design 決策 4). Task names are compared through ``lower()``, which SQLite
applies to ASCII letters only (system-design T4).
"""

import typing
import uuid
from collections.abc import Collection, Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import (
    ColumnElement,
    CursorResult,
    Select,
    String,
    and_,
    cast,
    exists,
    false,
    func,
    or_,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TASK_ROLES, TaskRole
from app.modules.task.models import Task, TaskConfigVersion, TaskMembership

__all__ = [
    "LIKE_ESCAPE",
    "ArchiveTarget",
    "TaskFilters",
    "TaskKeyword",
    "TaskMembershipRepository",
    "TaskPage",
    "TaskRepository",
    "TaskRow",
    "TaskScope",
    "active_membership",
]

LIKE_ESCAPE = "\\"
"""The escape character of a keyword pattern (the service's ``build_keyword_match``)."""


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
    task_is_open = exists().where(
        Task.id == TaskMembership.task_id,
        Task.archived_at.is_(None),
    )
    return and_(
        TaskMembership.user_id == user_id,
        TaskMembership.membership_status == "active",
        task_is_open,
    )


class TaskMembershipRepository:
    """Reads ``task_membership``; never writes and never commits.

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


@dataclass(frozen=True)
class TaskScope:
    """Whose tasks the list reads.

    Attributes:
        member_id: Only the open tasks this account holds an effective role in; ``None``
            for every open task (a system administrator).
    """

    member_id: uuid.UUID | None


@dataclass(frozen=True)
class TaskKeyword:
    """A keyword expanded per column; a task matches when any one holds.

    Attributes:
        pattern: A lower-cased ``LIKE`` pattern for the name, escaped with ``LIKE_ESCAPE``.
        statuses: Statuses the keyword matches.
        output_types: Output-type keys the keyword matches.
    """

    pattern: str
    statuses: frozenset[str]
    output_types: frozenset[str]


@dataclass(frozen=True)
class TaskFilters:
    """The list conditions, all applied together; ``None`` means "any".

    Attributes:
        keyword: The expanded keyword.
        output_type: One output-type key the task must have.
        statuses: The statuses the task must be in; an empty set matches nothing.
    """

    keyword: TaskKeyword | None = None
    output_type: str | None = None
    statuses: frozenset[str] | None = None


@dataclass(frozen=True)
class TaskRow:
    """What the list reads of one task; never an ORM object.

    Attributes:
        id: The task ID.
        name: The task name.
        status: The stored status.
        outputs: The output-type keys of the current configuration, in order.
        updated_at: When the task last changed.
    """

    id: uuid.UUID
    name: str
    status: str
    outputs: tuple[str, ...]
    updated_at: datetime


@dataclass(frozen=True)
class TaskPage:
    """One page of the list and the number of matching tasks.

    Attributes:
        rows: The page, newest ``updated_at`` first, ``id`` descending on a tie.
        total: How many tasks match the conditions.
    """

    rows: tuple[TaskRow, ...]
    total: int


def _outputs() -> ColumnElement[Any]:
    return TaskConfigVersion.config_payload["outputs"]


def _has_output(key: str) -> ColumnElement[bool]:
    return cast(_outputs(), String).contains(f'"{key}"', autoescape=True)


def _any_output(keys: Iterable[str]) -> ColumnElement[bool]:
    return or_(false(), *(_has_output(key) for key in sorted(keys)))


def _keyword(keyword: TaskKeyword) -> ColumnElement[bool]:
    return or_(
        func.lower(Task.name).like(keyword.pattern, escape=LIKE_ESCAPE),
        Task.status.in_(sorted(keyword.statuses)),
        _any_output(keyword.output_types),
    )


def _conditions(scope: TaskScope, filters: TaskFilters) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = [Task.archived_at.is_(None)]
    if scope.member_id is not None:
        conditions.append(
            exists().where(TaskMembership.task_id == Task.id, active_membership(scope.member_id))
        )
    if filters.keyword is not None:
        conditions.append(_keyword(filters.keyword))
    if filters.output_type is not None:
        conditions.append(_has_output(filters.output_type))
    if filters.statuses is not None:
        conditions.append(Task.status.in_(sorted(filters.statuses)))
    return conditions


def _output_keys(value: object) -> tuple[str, ...]:
    """Return the stored ``outputs`` as keys; anything that is not a list of strings is none."""
    if not isinstance(value, list):
        return ()
    return tuple(key for key in value if isinstance(key, str))


@dataclass(frozen=True)
class ArchiveTarget:
    """An open task as the archive reads it again after a conditional archive missed.

    Attributes:
        id: The task ID.
        status: The stored status.
    """

    id: uuid.UUID
    status: str


class TaskRepository:
    """Reads the task list and archives draft tasks; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _matching(
        self, columns: Select[Any], scope: TaskScope, filters: TaskFilters
    ) -> Select[Any]:
        return columns.join(
            TaskConfigVersion,
            and_(
                TaskConfigVersion.id == Task.current_config_version_id,
                TaskConfigVersion.task_id == Task.id,
            ),
        ).where(*_conditions(scope, filters))

    async def page(
        self, scope: TaskScope, filters: TaskFilters, limit: int, offset: int
    ) -> TaskPage:
        """Return one page of open tasks and the total, both under the same conditions.

        Args:
            scope: Whose tasks to read.
            filters: The conditions, all applied together.
            limit: The page size.
            offset: How many matches to skip; past the end gives an empty page.

        Returns:
            The page and the total; only the output types are read of the configuration.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        total = await self._session.scalar(
            self._matching(select(func.count()).select_from(Task), scope, filters)
        )
        result = await self._session.execute(
            self._matching(
                select(Task.id, Task.name, Task.status, Task.updated_at, _outputs()),
                scope,
                filters,
            )
            .order_by(Task.updated_at.desc(), Task.id.desc())
            .limit(limit)
            .offset(offset)
        )
        rows = tuple(
            TaskRow(
                id=task_id,
                name=name,
                status=status,
                outputs=_output_keys(outputs),
                updated_at=updated_at,
            )
            for task_id, name, status, updated_at, outputs in result.all()
        )
        return TaskPage(rows=rows, total=total or 0)

    async def archive_draft(
        self,
        task_id: uuid.UUID,
        actor_id: uuid.UUID,
        now: datetime,
        *,
        leader_user_id: uuid.UUID | None,
    ) -> bool:
        """Archive the task in one conditional ``UPDATE`` when it is an open draft.

        The decision and the write are one statement, so a task pushed on or a leader
        removed in between is never archived. ``archived_at`` and ``updated_at`` become
        ``now`` and ``archived_by_user_id`` becomes ``actor_id``.

        Args:
            task_id: The task.
            actor_id: The account recorded as archiving it.
            now: The archive time.
            leader_user_id: When given, the task must also have this account as an
                effective project leader (``active_membership``); ``None`` for a system
                administrator, who is decided by the system role alone.

        Returns:
            Whether one row was archived.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        conditions = [Task.id == task_id, Task.status == "draft", Task.archived_at.is_(None)]
        if leader_user_id is not None:
            conditions.append(
                exists().where(
                    TaskMembership.task_id == Task.id,
                    TaskMembership.task_role == "project_leader",
                    active_membership(leader_user_id),
                )
            )
        result = await self._session.execute(
            update(Task)
            .where(*conditions)
            .values(archived_at=now, archived_by_user_id=actor_id, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def find_for_archive(self, task_id: uuid.UUID) -> ArchiveTarget | None:
        """Return the task when it exists and is not archived, otherwise ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        row = (
            await self._session.execute(
                select(Task.id, Task.status).where(Task.id == task_id, Task.archived_at.is_(None))
            )
        ).first()
        return None if row is None else ArchiveTarget(id=row.id, status=row.status)
