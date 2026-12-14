"""Shared helpers for the user-management integration tests (spec 06-01).

``admin`` creates a system administrator and signs one device in as it; ``member``
does the same for a platform member. ``MANAGED_USER_KEYS`` is the exact key set of
every ``ManagedUserData``. ``ENDPOINTS`` lists the eight operations with a valid
request each, so one parametrised test can prove a platform member is refused on all.
``audit_rows`` reads an account's audit records back; ``refused_inserts`` makes the
database refuse every insert into one table, the way a failing table would, and
``refused_audit_writes`` does so for the audit table.
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import set_user, signed_in

__all__ = [
    "ENDPOINTS",
    "MANAGED_USER_KEYS",
    "USERS_PATH",
    "add_accounts",
    "admin",
    "audit_rows",
    "endpoint_path",
    "member",
    "refused_audit_writes",
    "refused_inserts",
    "user_path",
]

USERS_PATH = "/api/v1/users"

MANAGED_USER_KEYS = frozenset(
    {
        "id",
        "name",
        "email",
        "role",
        "status",
        "createdAt",
        "isSeeder",
        "passwordSetupPending",
        "setupMailUnsent",
        "deletedCode",
    }
)
"""The ten keys of every account in a user-management response."""

T0 = datetime(2026, 11, 1, 0, 0, tzinfo=UTC)
"""The creation time ``add_accounts`` counts up from."""


def user_path(user_id: object, suffix: str = "") -> str:
    """Return ``/api/v1/users/{user_id}`` with an optional sub-resource suffix."""
    return f"{USERS_PATH}/{user_id}{suffix}"


async def admin(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    email: str = "admin@example.com",
    **extra: Any,
) -> tuple[Browser, User]:
    """Create a system administrator with a local password and sign one device in."""
    return await signed_in(client, db, email=email, role="super_admin", **extra)


async def member(
    client: httpx.AsyncClient, db: AsyncSession, *, email: str = "member@example.com"
) -> tuple[Browser, User]:
    """Create a platform member with a local password and sign one device in."""
    return await signed_in(client, db, email=email, role="user")


async def add_accounts(
    db: AsyncSession, count: int, *, prefix: str, name: str = "Lin", **extra: Any
) -> list[User]:
    """Add ``count`` accounts created one minute apart, oldest first.

    Emails are ``{prefix}{n}@example.com``; ``created_at`` is ``T0`` plus ``n`` minutes,
    so the newest is the last one returned.
    """
    users: list[User] = []
    for index in range(count):
        user = await add_user(
            db, email=f"{prefix}{index:02d}@example.com", name=f"{name} {index:02d}", **extra
        )
        await set_user(db, user.id, created_at=T0 + timedelta(minutes=index))
        users.append(user)
    return users


ENDPOINTS: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", USERS_PATH, None),
    ("GET", user_path("{target}"), None),
    ("GET", user_path("{target}", "/account-changes"), None),
    ("PUT", user_path("{target}"), {"name": "Ann", "email": "ann@example.com", "role": "user"}),
    ("PUT", user_path("{target}", "/account-status"), {"status": "inactive"}),
    ("POST", USERS_PATH, {"name": "Ann", "email": "new@example.com", "role": "user"}),
    ("POST", user_path("{target}", "/password-setup-mails"), {}),
    ("DELETE", user_path("{target}"), None),
]
"""Each operation as (method, path with a ``{target}`` placeholder, JSON body)."""


def endpoint_path(path: str, target: uuid.UUID) -> str:
    """Return ``path`` with its ``{target}`` placeholder filled in."""
    return path.replace("{target}", str(target))


async def audit_rows(db: AsyncSession, target: uuid.UUID | None = None) -> list[AuditEvent]:
    """Return the audit records, of ``target`` only when given, oldest first, freshly read."""
    query = select(AuditEvent).order_by(AuditEvent.id).execution_options(populate_existing=True)
    if target is not None:
        query = query.where(AuditEvent.target_id == str(target))
    return list((await db.execute(query)).scalars())


@asynccontextmanager
async def refused_inserts(db: AsyncSession, table: str) -> AsyncIterator[None]:
    """Make the database refuse every insert into ``table`` inside the block.

    A trigger raises on each insert, so the request's flush or commit fails at the
    database, as a broken table would; it is removed again on exit. ``table`` is one of
    this suite's literal table names, never input.
    """
    name = f"test_refuse_{table}"
    bind = db.bind
    if bind is None:
        raise RuntimeError("refused_inserts needs a session bound to an engine")
    postgres = bind.dialect.name == "postgresql"
    statements: tuple[str, ...]
    if postgres:
        statements = (
            f"CREATE OR REPLACE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql AS"
            " $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$",
            f"CREATE TRIGGER {name} BEFORE INSERT ON {table}"
            f" FOR EACH ROW EXECUTE FUNCTION {name}()",
        )
    else:
        statements = (
            f"CREATE TRIGGER {name} BEFORE INSERT ON {table}"
            " BEGIN SELECT RAISE(ABORT, 'refused by the test'); END",
        )
    for statement in statements:
        await db.execute(text(statement))
    await db.commit()
    try:
        yield
    finally:
        if postgres:
            await db.execute(text(f"DROP TRIGGER IF EXISTS {name} ON {table}"))
            await db.execute(text(f"DROP FUNCTION IF EXISTS {name}()"))
        else:
            await db.execute(text(f"DROP TRIGGER IF EXISTS {name}"))
        await db.commit()


def refused_audit_writes(db: AsyncSession) -> AbstractAsyncContextManager[None]:
    """Make the database refuse every new audit record inside the block."""
    return refused_inserts(db, "audit_events")
