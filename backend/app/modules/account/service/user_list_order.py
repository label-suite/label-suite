"""How the account list is ordered (spec 06-01 §帳號列表 第 12、13 條; user-list-controls D1, D3).

It takes accounts as the response shows them, not as they are stored. A deleted account has
neither a name nor an Email there, so its old values and the ones stored in their place cannot
have a part in the order, whatever is written here. What decides between accounts alike is what
is seen of them, always in the same direction.
"""

from typing import get_args

from app.core.auth import SystemRole
from app.core.list_sorting import ListSorting, SortColumn, SortKey
from app.core.text_order import TextKey, exact_key, text_key
from app.modules.account.schemas import AccountStatus, ManagedUserData, UserListSort

__all__ = ["USER_LIST_ORDER"]

_ROLES: tuple[SystemRole, ...] = ("super_admin", "user")
_STATUSES: tuple[AccountStatus, ...] = ("active", "inactive", "deleted")


def _by_reading(value: str | None) -> TextKey | None:
    return None if value is None else text_key(value)


def _by_letter(value: str | None) -> TextKey | None:
    return None if value is None else exact_key(value)


USER_LIST_ORDER: ListSorting[ManagedUserData] = ListSorting(
    get_args(UserListSort),
    {
        "name": SortColumn(lambda row: _by_reading(row.name)),
        "email": SortColumn(lambda row: _by_reading(row.email)),
        "created_at": SortColumn(lambda row: row.created_at),
    },
    [
        SortKey(lambda row: row.created_at, descending=True),
        SortKey(lambda row: _by_reading(row.name)),
        SortKey(lambda row: _by_reading(row.email)),
        SortKey(lambda row: _ROLES.index(row.role)),
        SortKey(lambda row: _STATUSES.index(row.status)),
        # Whether the button to deactivate the account can be pressed.
        SortKey(lambda row: row.is_seeder),
        # Whether there is a button to send the set-password mail again.
        SortKey(lambda row: row.status == "active" and row.password_setup_pending),
        SortKey(lambda row: _by_letter(row.deleted_code)),
        SortKey(lambda row: _by_letter(row.name)),
    ],
    row_id=lambda row: row.id,
)
"""The account list by ``UserListSort``."""
