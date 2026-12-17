"""Task member management (spec 03-03 §成員管理; design D7, D8, D13).

``TaskMemberService`` runs after ``require_permission(task.members.manage)`` has granted
the request; there is no status condition, so an open task's members change in any
status. Accounts are read only through ``member_directory``. Every work number (a
reviewer's load, the review assignment block) is read from ``workload.TASK_WORKLOAD`` at
call time, so all of them come from one derivation and a later change replaces the source
without touching this service.
"""

import uuid
from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.repository import (
    MemberRow,
    ReviewRosterRepository,
    RosterRow,
    TaskMembershipRepository,
    TaskRepository,
)
from app.modules.task.schemas import (
    MEMBER_SEARCH_LIMIT,
    MEMBER_SEARCH_MIN_LENGTH,
    AssignableRole,
    TaskMemberCandidateData,
    TaskMemberData,
    TaskMemberOverviewData,
    TaskMemberPageData,
    TaskMemberSearchData,
    TaskReviewAssignmentsData,
    TaskReviewerAssignmentData,
    TaskReviewLoadData,
)
from app.modules.task.service import member_directory, workload
from app.modules.task.service.member_directory import MemberAccount
from app.modules.task.service.workload import OpenWork

__all__ = [
    "TaskMemberService",
    "build_task_member_service",
    "get_task_member_service",
    "member_data",
]


def _load(work: OpenWork) -> TaskReviewLoadData:
    return TaskReviewLoadData(
        assigned=work.pending_reviews + work.completed_reviews,
        pending=work.pending_reviews,
        completed=work.completed_reviews,
    )


def member_data(
    row: MemberRow,
    account: MemberAccount | None,
    work: OpenWork | None,
    *,
    last_active_leader: bool,
) -> TaskMemberData:
    """Return one member row as the response names it.

    Args:
        row: The membership or invitation.
        account: The member's account; ``None`` for an invitation.
        work: The reviewer's work; ``None`` for every other row.
        last_active_leader: Whether this is the task's last active project leader.

    Raises:
        LookupError: A membership's account cannot be read; a server fault.
    """
    if row.kind == "membership" and account is None:
        raise LookupError("a member's account cannot be read")
    return TaskMemberData.model_validate(
        {
            "kind": row.kind,
            "id": row.id,
            "name": None if account is None else account.name,
            "deleted_code": None if account is None else account.deleted_code,
            "email": row.email if account is None else account.email,
            "task_role": row.task_role,
            "status": row.status,
            "review_load": None if work is None else _load(work),
            "joined_at": row.joined_at,
            "last_activity_at": row.last_activity_at,
            "last_active_leader": last_active_leader,
        }
    )


class TaskMemberService:
    """Reads and changes a task's members for one granted caller.

    Args:
        db: The request's session.
        mail_configured: Whether the deployment can send invitations.
    """

    def __init__(self, db: AsyncSession, *, mail_configured: bool) -> None:
        self._db = db
        self._mail_configured = mail_configured
        self._memberships = TaskMembershipRepository(db)
        self._rosters = ReviewRosterRepository(db)

    async def overview(self, grant: AccessGrant, limit: int, offset: int) -> TaskMemberOverviewData:
        """Return one page of the member list, the review assignments and the entry points.

        Args:
            grant: The ``task.members.manage`` grant of the task-scoped request.
            limit: The page size, 1 to 100.
            offset: The rows to skip, at least 0.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            LookupError: A member's account cannot be read; a server fault.
            Exception: Whatever a read raises, unchanged.
        """
        task_id = await self._open_task(grant)
        page = await self._memberships.page_members(task_id, limit, offset)
        reviewers = await self._rosters.effective(task_id)
        people = {r.user_id for r in page.rows if r.user_id is not None}
        people.update(r.user_id for r in reviewers)
        accounts = await member_directory.accounts(self._db, people)
        reviewer_rows = {r.id for r in page.rows if r.task_role == "reviewer" and r.user_id}
        source = workload.TASK_WORKLOAD
        work = await source.open_work(
            self._db, task_id, {*reviewer_rows, *(r.membership_id for r in reviewers)}
        )
        leaders = await self._memberships.active_count(task_id, "project_leader")
        items = [
            member_data(
                row,
                accounts.get(row.user_id) if row.user_id is not None else None,
                work.get(row.id) if row.id in reviewer_rows else None,
                last_active_leader=_is_last_leader(row, leaders),
            )
            for row in page.rows
        ]
        pools = await source.review_pools(self._db, task_id)
        return TaskMemberOverviewData(
            members=TaskMemberPageData(
                items=items,
                total=page.total,
                limit=limit,
                offset=offset,
                has_more=offset + len(items) < page.total,
            ),
            review_assignments=TaskReviewAssignmentsData(
                unassigned_reviews=pools.unassigned_reviews,
                reviewers=[_assignment(r, accounts, work) for r in reviewers],
                disputes_pending=pools.disputes_pending,
                exceptions_pending=pools.exceptions_pending,
            ),
            invitation_available=self._mail_configured,
            search_min_length=MEMBER_SEARCH_MIN_LENGTH,
            search_limit=MEMBER_SEARCH_LIMIT,
        )

    async def search(
        self, grant: AccessGrant, keyword: str, task_role: AssignableRole
    ) -> TaskMemberSearchData:
        """Return at most ``MEMBER_SEARCH_LIMIT`` accounts to add with ``task_role``.

        A keyword under ``MEMBER_SEARCH_MIN_LENGTH`` characters after trimming answers
        nothing and reads nothing. Accounts already holding the role in the task (in any
        status but removed) are left out; another role does not count.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            Exception: Whatever a read raises, unchanged.
        """
        task_id = await self._open_task(grant)
        if len(keyword.strip()) < MEMBER_SEARCH_MIN_LENGTH:
            return TaskMemberSearchData(items=[])
        holders = await self._memberships.holders(task_id, task_role)
        found = await member_directory.search(
            self._db, keyword, exclude_ids=holders, limit=MEMBER_SEARCH_LIMIT
        )
        counts = await self._memberships.active_task_counts([a.id for a in found])
        return TaskMemberSearchData(
            items=[
                TaskMemberCandidateData(
                    user_id=account.id,
                    name=account.name or "",
                    email=account.email or "",
                    active_task_count=counts.get(account.id, 0),
                )
                for account in found
            ]
        )

    async def _open_task(self, grant: AccessGrant) -> uuid.UUID:
        """Return the granted task's ID once it is confirmed open."""
        if grant.task_id is None:
            raise ValueError("member management needs a task-scoped grant")
        if await TaskRepository(self._db).find_for_archive(grant.task_id) is None:
            raise NotFoundError
        return grant.task_id


def _is_last_leader(row: MemberRow, active_leaders: int) -> bool:
    return (
        row.kind == "membership"
        and row.task_role == "project_leader"
        and row.status == "active"
        and active_leaders == 1
    )


def _assignment(
    reviewer: RosterRow,
    accounts: Mapping[uuid.UUID, MemberAccount],
    work: Mapping[uuid.UUID, OpenWork],
) -> TaskReviewerAssignmentData:
    account = accounts.get(reviewer.user_id)
    if account is None:
        raise LookupError("a reviewer's account cannot be read")
    load = _load(work[reviewer.membership_id])
    return TaskReviewerAssignmentData(
        membership_id=reviewer.membership_id,
        name=account.name,
        deleted_code=account.deleted_code,
        assigned=load.assigned,
        pending=load.pending,
        completed=load.completed,
        arbiter=reviewer.selected and reviewer.arbiter,
    )


def build_task_member_service(db: AsyncSession, *, mail_configured: bool) -> TaskMemberService:
    """Return the service over ``db``."""
    return TaskMemberService(db, mail_configured=mail_configured)


def get_task_member_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskMemberService:
    """FastAPI dependency: the service over the request's session and the mail setting."""
    settings: Settings = request.app.state.settings
    return build_task_member_service(db, mail_configured=settings.mail_configured())
