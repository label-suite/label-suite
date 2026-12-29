"""How the member list is ordered (spec 03-03 §成員管理 第 32 條; member-list-sorting D1, D2).

It takes rows as the response shows them, not as they are stored. A deleted account has neither
a name nor an Email there, and an invitation has only the Email it was sent to: whether that
Email has an account is not known here, so the order cannot tell it, whatever is written below.
What decides between rows alike is what is seen of them, always in the same direction. Handing
out the official run does not look at this order; it has its own.
"""

from typing import get_args

from app.core.list_sorting import ListSorting, SortColumn, SortKey
from app.core.permissions import TaskRole
from app.core.text_order import TextKey, exact_key, text_key
from app.modules.task.schemas import MemberListSort, MemberStatus, TaskMemberData

__all__ = ["MEMBER_LIST_ORDER"]

_ROLES: tuple[TaskRole, ...] = ("project_leader", "reviewer", "annotator")
_STATUSES: tuple[MemberStatus, ...] = ("active", "disabled", "invited", "invitation_expired")


def _shown(row: TaskMemberData) -> str | None:
    """Return the text of the name column; a deleted account shows only a code there."""
    return row.email if row.kind == "invitation" else row.name


def _by_reading(value: str | None) -> TextKey | None:
    return None if value is None else text_key(value)


def _by_letter(value: str | None) -> TextKey | None:
    return None if value is None else exact_key(value)


def _pending(row: TaskMemberData) -> int | None:
    return None if row.review_load is None else row.review_load.pending


def _assigned(row: TaskMemberData) -> int | None:
    return None if row.review_load is None else row.review_load.assigned


MEMBER_LIST_ORDER: ListSorting[TaskMemberData] = ListSorting(
    get_args(MemberListSort),
    {
        "name": SortColumn(lambda row: _by_reading(_shown(row))),
        "review_load": SortColumn(_pending),
        "joined_at": SortColumn(lambda row: row.joined_at),
        "last_active": SortColumn(lambda row: row.last_activity_at),
    },
    [
        SortKey(lambda row: row.joined_at),
        SortKey(lambda row: _by_reading(_shown(row))),
        SortKey(lambda row: _by_reading(row.email)),
        SortKey(lambda row: _ROLES.index(row.task_role)),
        # The buttons of a row follow from its status, too.
        SortKey(lambda row: _STATUSES.index(row.status)),
        SortKey(_pending),
        SortKey(_assigned),
        SortKey(lambda row: row.last_activity_at, descending=True),
        SortKey(lambda row: _by_letter(row.deleted_code)),
        SortKey(lambda row: _by_letter(_shown(row))),
        SortKey(lambda row: _by_letter(row.email)),
    ],
    row_id=lambda row: row.id,
    pinned=lambda row: row.task_role == "project_leader",
)
"""The member list by ``MemberListSort``; project leaders stay on top."""
