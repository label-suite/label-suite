"""The hand-off point when a task membership lapses (task-members-settings design D8).

Disabling or removing a member calls every handler in ``MEMBERSHIP_LAPSE_HANDLERS``, in the
same transaction and over the same session as the membership change; enabling calls none.
A handler hands the member's open work back (an annotator's unsubmitted items, a
reviewer's pending reviews). It must not commit or roll back; any exception it raises
makes the member change roll back as a whole and pass on unchanged. Handlers make no
assumption about each other's order.

The registry holds the annotator side, ``AnnotatorWorkRelease`` (submission-tables design
D4): an annotator's unsubmitted slots in an open cycle go back to unassigned and their
drafts are abandoned, while submitted slots are kept. The reviewer side (pending reviews
back to the unassigned pool) lands with the review tables, which add their handler to the
tuple here without changing member management. A project leader holds no work.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol, runtime_checkable

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.service.annotation_work import AnnotatorWorkRelease

__all__ = ["MEMBERSHIP_LAPSE_HANDLERS", "LapseKind", "MembershipLapse", "MembershipLapseHandler"]

LapseKind = Literal["disabled", "removed"]
"""How a membership lapsed."""


@dataclass(frozen=True)
class MembershipLapse:
    """One membership that has just been disabled or removed.

    Attributes:
        task_id: The task.
        membership_id: The membership that lapsed.
        task_role: The role the membership holds.
        kind: Whether it was disabled or removed.
        at: When it lapsed; the member change's single ``now``.
    """

    task_id: uuid.UUID
    membership_id: uuid.UUID
    task_role: TaskRole
    kind: LapseKind
    at: datetime


@runtime_checkable
class MembershipLapseHandler(Protocol):
    """Releases what a lapsed membership still holds."""

    async def release(self, db: AsyncSession, lapse: MembershipLapse) -> None:
        """Release the lapsed member's open work within the caller's transaction.

        Args:
            db: The member change's session; written but never committed or rolled back.
            lapse: The membership that lapsed.

        Raises:
            Exception: Anything; the member change rolls back and passes it on.
        """
        ...


MEMBERSHIP_LAPSE_HANDLERS: tuple[MembershipLapseHandler, ...] = (AnnotatorWorkRelease(),)
"""Every handler called when a membership is disabled or removed."""
