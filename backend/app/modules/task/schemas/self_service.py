"""Schemas of the two task endpoints that take no task (schemas layer; api-contract.md).

Accepting an invitation answers only two yes-or-no questions, and the role summary only the
caller's own role names: neither names a task, so a link that reached the wrong person tells
them nothing (Hard Rule 6).
"""

from typing import Annotated

from pydantic import Field, StrictStr

from app.core.permissions import TaskRole
from app.core.schemas import RequestModel, ResponseModel

__all__ = [
    "TaskInvitationAcceptanceCreate",
    "TaskInvitationAcceptanceData",
    "TaskRoleSummaryData",
]


class TaskInvitationAcceptanceCreate(RequestModel):
    """Accepting the invitation of a mail's link.

    Attributes:
        token: The ``taskInvitation`` code of the link; 1 to 128 characters.
    """

    token: Annotated[StrictStr, Field(min_length=1, max_length=128)]


class TaskInvitationAcceptanceData(ResponseModel):
    """What came of an invitation's link; never which task, or why it no longer works.

    Attributes:
        accepted: The link works and the caller's current Email was invited.
        link_invalid: The link no longer works and the caller does not hold its role in its
            task. Never true together with ``accepted``; when both are false there is nothing to
            say, which does not tell "already in the task" from "someone else's link".
    """

    accepted: bool
    link_invalid: bool


class TaskRoleSummaryData(ResponseModel):
    """The caller's effective task roles.

    Attributes:
        held_roles: The distinct roles, project leader, reviewer, annotator in that order.
    """

    held_roles: list[TaskRole]
