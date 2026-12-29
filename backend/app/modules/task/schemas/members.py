"""Schemas of task member management (schemas layer; api-contract.md).

Every response lists its fields explicitly (security-agent-rules S4). A member row names
the account as it is now: a deleted account only by its deletion code, never by name or
Email. Email reaches only the callers who may manage the task's members. No schema carries
an annotation, an answer or a link token (Hard Rule 6).
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field, StrictStr

from app.core.permissions import TaskRole
from app.core.schemas import RequestModel, ResponseModel, Timestamp

__all__ = [
    "DEFAULT_MEMBER_LIST_SORT",
    "MEMBER_SEARCH_LIMIT",
    "MEMBER_SEARCH_MIN_LENGTH",
    "AssignableRole",
    "MemberKind",
    "MemberListSort",
    "MemberStatus",
    "MemberToggle",
    "TaskMemberSearchItemData",
    "TaskMemberData",
    "TaskMemberInvitationCreate",
    "TaskMemberOverviewData",
    "TaskMemberPageData",
    "TaskMemberSearchData",
    "TaskMembershipCreate",
    "TaskMembershipImpactData",
    "TaskMembershipStatusUpdate",
    "TaskReviewAssignmentsData",
    "TaskReviewLoadData",
    "TaskReviewerAssignmentData",
]

MEMBER_SEARCH_MIN_LENGTH = 2
"""The fewest characters a search keyword needs after trimming."""

MEMBER_SEARCH_LIMIT = 20
"""The most accounts one search returns."""

AssignableRole = Literal["reviewer", "annotator"]
"""A task role a project leader can give by adding or inviting someone."""

MemberKind = Literal["membership", "invitation"]
"""Whether a member row is a membership or a pending invitation."""

MemberStatus = Literal["active", "disabled", "invited", "invitation_expired"]
"""A member row's status as the member list shows it; the last two are of an invitation not
accepted yet, last sent less than 7 days ago or longer."""

MemberListSort = Literal[
    "name.asc",
    "name.desc",
    "review_load.asc",
    "review_load.desc",
    "joined_at.asc",
    "joined_at.desc",
    "last_active.asc",
    "last_active.desc",
]
"""What the member list can be ordered by: one column and its direction."""

DEFAULT_MEMBER_LIST_SORT: MemberListSort = "joined_at.asc"
"""The order when none is asked for: who joined first comes first."""

MemberToggle = Literal["active", "disabled"]
"""The statuses a project leader can set on a membership."""


class TaskReviewLoadData(ResponseModel):
    """A reviewer's review load; ``assigned`` is always ``pending + completed``.

    Attributes:
        assigned: Reviews assigned to the reviewer.
        pending: Assigned reviews not yet done.
        completed: Reviews done.
    """

    assigned: int
    pending: int
    completed: int


class TaskMemberData(ResponseModel):
    """One row of the member list: a membership or a pending invitation.

    Attributes:
        kind: ``membership`` or ``invitation``.
        id: The membership's or the invitation's ID.
        name: The account's name now; ``None`` for an invitation or a deleted account.
        deleted_code: The deleted account's code; ``None`` otherwise.
        email: The account's or the invited Email; ``None`` for a deleted account.
        task_role: The task role.
        status: ``active`` or ``disabled``; ``invited`` or ``invitation_expired`` for an
            invitation, judged when the platform reads it.
        review_load: A reviewer's load; ``None`` for every other row.
        joined_at: When the membership began, or when the invitation was first sent (UTC).
        last_activity_at: When the member last worked in the task; ``None`` before.
        last_active_leader: Whether this is the task's last active project leader.
    """

    kind: MemberKind
    id: uuid.UUID
    name: str | None
    deleted_code: str | None
    email: str | None
    task_role: TaskRole
    status: MemberStatus
    review_load: TaskReviewLoadData | None
    joined_at: Timestamp
    last_activity_at: Timestamp | None
    last_active_leader: bool


class TaskMemberPageData(ResponseModel):
    """One page of the member list.

    Attributes:
        items: The page's rows.
        total: How many rows the whole list has.
        limit: The page size asked for.
        offset: The rows skipped.
        has_more: Whether rows follow this page.
    """

    items: list[TaskMemberData]
    total: int
    limit: int
    offset: int
    has_more: bool


class TaskReviewerAssignmentData(ResponseModel):
    """One active reviewer in the review assignment block.

    Attributes:
        membership_id: The reviewer's membership.
        name: The current name; ``None`` once the account is deleted.
        deleted_code: The deleted account's code; ``None`` otherwise.
        assigned: Reviews assigned, ``pending + completed``.
        pending: Assigned reviews not yet done.
        completed: Reviews done.
        arbiter: Whether the reviewer is on the effective arbiter roster.
    """

    membership_id: uuid.UUID
    name: str | None
    deleted_code: str | None
    assigned: int
    pending: int
    completed: int
    arbiter: bool


class TaskReviewAssignmentsData(ResponseModel):
    """How the task's reviews are spread, from the same source as the member list.

    Attributes:
        unassigned_reviews: Reviews no reviewer holds.
        reviewers: Every active reviewer, not paged.
        disputes_pending: Disputes waiting for an arbiter.
        exceptions_pending: Final exceptions waiting to be handled.
    """

    unassigned_reviews: int
    reviewers: list[TaskReviewerAssignmentData]
    disputes_pending: int
    exceptions_pending: int


class TaskMemberOverviewData(ResponseModel):
    """The member management tab, read in one call.

    Attributes:
        members: One page of the member list.
        review_assignments: The review assignment block.
        invitation_available: Whether the deployment can send invitations.
        search_min_length: The fewest characters a search keyword needs.
        search_limit: The most accounts one search returns.
    """

    members: TaskMemberPageData
    review_assignments: TaskReviewAssignmentsData
    invitation_available: bool
    search_min_length: int
    search_limit: int


class TaskMemberSearchItemData(ResponseModel):
    """One account a search found.

    Attributes:
        user_id: The account, sent back to add it.
        name: Its name.
        email: Its Email.
        active_task_count: How many ongoing tasks it is an active member of.
    """

    user_id: uuid.UUID
    name: str
    email: str
    active_task_count: int


class TaskMemberSearchData(ResponseModel):
    """What a search found.

    Attributes:
        items: At most ``MEMBER_SEARCH_LIMIT`` accounts, by name.
    """

    items: list[TaskMemberSearchItemData]


class TaskMembershipImpactData(ResponseModel):
    """What disabling or removing one membership would leave behind; nothing is written.

    Attributes:
        open_annotations: The member's annotation items not yet submitted.
        pending_reviews: The member's reviews not yet done.
        annotator_shortfall: The row is an active annotator, and fewer active annotators
            than the minimum would remain.
        reviewer_shortfall: The row is an active reviewer, and nobody else could be given a
            review: on the roster, not arbitrating, active, and with an account that can be used.
    """

    open_annotations: int
    pending_reviews: int
    annotator_shortfall: bool
    reviewer_shortfall: bool


class TaskMembershipCreate(RequestModel):
    """Adding an account to the task.

    Attributes:
        user_id: The account a search found.
        task_role: ``reviewer`` or ``annotator``.
    """

    user_id: uuid.UUID
    task_role: AssignableRole


class TaskMembershipStatusUpdate(RequestModel):
    """Disabling or enabling one membership.

    Attributes:
        status: ``active`` or ``disabled``.
    """

    status: MemberToggle


class TaskMemberInvitationCreate(RequestModel):
    """Inviting an Email to the task.

    Attributes:
        email: The Email as typed; checked after normalising (a rule, never echoed).
        task_role: ``reviewer`` or ``annotator``.
    """

    email: Annotated[StrictStr, Field(min_length=1, max_length=320)]
    task_role: AssignableRole
