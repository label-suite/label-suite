"""Record the data-changing statements a block runs, to check the account lock comes first.

``recorded_writes`` listens on every ``Engine`` in the process (the app, the worker and a
test's own engine each build their own), so a request's statements are caught without
reaching into the app. Each ``Write`` keeps its verb, table, statement and bound values.
``assert_locked_first`` checks the rule of the account write gate (issue #1017): the
first statement that writes an account table is the gate's lock of the target's
``users`` row, ``UPDATE users SET updated_at=users.updated_at WHERE users.id = :id``,
with nothing else in the ``WHERE``; the administrator-set lock may come before it.
"""

import re
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Engine, event

__all__ = [
    "ACCOUNT_TABLES",
    "Write",
    "assert_locked_first",
    "is_admin_lock",
    "is_lock_of",
    "recorded_writes",
]

ACCOUNT_TABLES = frozenset(
    {
        "users",
        "account_session",
        "account_refresh_token",
        "account_password_token",
        "account_email_change_request",
        "account_notification_preference",
        "account_avatar_reclaim_candidate",
        "user_deletion_request",
        "audit_events",
    }
)
"""The account's own row and the rows it owns, plus the audit records naming it."""

_WRITE = re.compile(r"^\s*(INSERT INTO|UPDATE|DELETE FROM)\s+\"?(\w+)\"?", re.IGNORECASE)
_PARAM = r"(\?|\$\d+|%\(\w+\)s)(::\w+)?"
_LOCK = re.compile(
    r"^UPDATE users SET updated_at=users\.updated_at WHERE users\.id = " + _PARAM + "$"  # noqa: S608
)
_ADMIN_LOCK = re.compile(r"^UPDATE users SET updated_at=users\.updated_at WHERE users\.role = ")


@dataclass(frozen=True)
class Write:
    """One data-changing statement as the driver received it."""

    verb: str
    table: str
    statement: str
    parameters: tuple[str, ...]


def _values(parameters: Any) -> tuple[str, ...]:
    if isinstance(parameters, dict):
        parameters = list(parameters.values())
    if not isinstance(parameters, list | tuple):
        return ()
    return tuple(str(value).replace("-", "").lower() for value in parameters)


@contextmanager
def recorded_writes() -> Iterator[list[Write]]:
    """Yield a list that collects every ``INSERT``, ``UPDATE`` and ``DELETE`` run inside."""
    writes: list[Write] = []

    def record(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        found = _WRITE.match(statement)
        if found is not None:
            flat = " ".join(statement.split())
            writes.append(Write(found.group(1).upper(), found.group(2), flat, _values(parameters)))

    event.listen(Engine, "before_cursor_execute", record)
    try:
        yield writes
    finally:
        event.remove(Engine, "before_cursor_execute", record)


def is_lock_of(write: Write, user_id: uuid.UUID) -> bool:
    """Return whether ``write`` is the gate's lock of ``user_id``'s row and nothing else."""
    return _LOCK.match(write.statement) is not None and user_id.hex in write.parameters


def is_admin_lock(write: Write) -> bool:
    """Return whether ``write`` locks the set of active system administrators."""
    return _ADMIN_LOCK.match(write.statement) is not None


def assert_locked_first(
    writes: Sequence[Write], user_id: uuid.UUID, *, admins_first: bool = False
) -> None:
    """Assert the first write to an account table is the gate's lock of ``user_id``.

    Args:
        writes: What ``recorded_writes`` collected.
        user_id: The account the action changes.
        admins_first: The administrator-set lock must come right before it.
    """
    account_writes = [write for write in writes if write.table in ACCOUNT_TABLES]
    assert account_writes, "no statement wrote an account table"
    if admins_first:
        assert is_admin_lock(account_writes[0]), account_writes[0].statement
        account_writes = account_writes[1:]
    assert account_writes and is_lock_of(account_writes[0], user_id), [
        write.statement for write in account_writes[:3]
    ]
