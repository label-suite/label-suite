"""Fixtures for the admin integration tests: accounts, audit rows and a damaged matrix.

``role_db`` is a session on the migrated test database with the initial matrix, no
account and no audit row, restored after the test; ``role_client`` serves the harness
app on top of it and stops before the reset. Audit rows cannot be deleted and restrict
deleting the accounts they name, so the reset steps the audit schema down and up again
(``reset_audit_schema``). Helpers read back what a request left behind.

Role settings must refuse a stored matrix that is not trustworthy (spec 06-02
§讀回的矩陣不合法時; role-settings design D6, D14), including one whose fixed cells were
changed, which ``ck_admin_role_permission_fixed_cells`` normally forbids. ``unchecked``
writes such rows the way a direct database edit would and commits them, so the app's own
sessions read them through real requests.

SQLite skips CHECK constraints on the writing connection with ``PRAGMA
ignore_check_constraints``. PostgreSQL drops the constraint, writes, and adds it back
``NOT VALID`` in the same transaction, so the table is never without it once committed;
on teardown the matrix is reset and the constraint validated again. Each xdist worker
has its own PostgreSQL database, so no other test sees the window.
"""

from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import CheckConstraint, func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.sql import Executable

from app.core.audit import AuditEvent
from app.core.permissions import applicable_cells
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.integration.conftest import reset_audit_schema, reset_matrix
from tests.support.registration import serve

MATRIX_PATH = "/api/v1/role-matrix"
CHANGES_PATH = "/api/v1/role-matrix-changes"

type StoredRows = list[tuple[str, str, str, bool]]
type CellBody = dict[str, Any]

INITIAL_ROWS: StoredRows = sorted(
    (c.layer, c.role_key, c.key.value, c.allowed) for c in applicable_cells()
)
"""The 62 initial cells as ``stored_rows`` returns them."""


def initial_cells() -> list[CellBody]:
    """Return the 62 initial cells as a save body's ``cells``, in registry order."""
    return [
        {"roleKey": c.role_key, "permissionKey": c.key.value, "allowed": c.allowed}
        for c in applicable_cells()
    ]


def with_cell(cells: list[CellBody], role: str, key: str, allowed: bool) -> list[CellBody]:
    """Return ``cells`` with the value of one cell replaced."""
    return [
        {**c, "allowed": allowed} if (c["roleKey"], c["permissionKey"]) == (role, key) else c
        for c in cells
    ]


def without_cell(cells: list[CellBody], role: str, key: str) -> list[CellBody]:
    """Return ``cells`` without one cell."""
    return [c for c in cells if (c["roleKey"], c["permissionKey"]) != (role, key)]


type UncheckedWriter = Callable[..., Awaitable[None]]

FIXED_CELLS = "ck_admin_role_permission_fixed_cells"
"""The fixed-cell CHECK on ``admin_role_permission``, by its convention name."""


def _fixed_cells_sql() -> str:
    for constraint in AdminRolePermission.__table__.constraints:
        if isinstance(constraint, CheckConstraint) and constraint.name == FIXED_CELLS:
            return str(constraint.sqltext)
    raise AssertionError("admin_role_permission has no fixed_cells CHECK")


async def _write(engine: AsyncEngine, *statements: Executable) -> None:
    async with engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            await conn.execute(
                text(f"ALTER TABLE admin_role_permission DROP CONSTRAINT {FIXED_CELLS}")
            )
            for statement in statements:
                await conn.execute(statement)
            await conn.execute(
                text(
                    f"ALTER TABLE admin_role_permission ADD CONSTRAINT {FIXED_CELLS}"
                    f" CHECK ({_fixed_cells_sql()}) NOT VALID"
                )
            )
            return
        await conn.execute(text("PRAGMA ignore_check_constraints = ON"))
        try:
            for statement in statements:
                await conn.execute(statement)
        finally:
            await conn.execute(text("PRAGMA ignore_check_constraints = OFF"))


@pytest.fixture
async def unchecked(matrix_db: AsyncEngine) -> AsyncIterator[UncheckedWriter]:
    """Yield a writer that commits matrix rows past the fixed-cell CHECK.

    Call it as ``await unchecked(statement, ...)``; the statements run in one committed
    transaction. On teardown the matrix is back to its initial cells and, on PostgreSQL,
    the CHECK is validated again.
    """

    async def write(*statements: Executable) -> None:
        await _write(matrix_db, *statements)

    yield write
    await reset_matrix(matrix_db)
    if matrix_db.dialect.name == "postgresql":
        async with matrix_db.begin() as conn:
            await conn.execute(
                text(f"ALTER TABLE admin_role_permission VALIDATE CONSTRAINT {FIXED_CELLS}")
            )


@pytest.fixture
async def role_db(matrix_db: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session with the initial matrix, no account and no audit row."""
    await reset_audit_schema(matrix_db)
    try:
        async with async_sessionmaker(matrix_db, expire_on_commit=False)() as session:
            yield session
    finally:
        await reset_audit_schema(matrix_db)


@pytest.fixture
async def role_client(app: FastAPI, role_db: AsyncSession) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the harness app; its engine is disposed before ``role_db`` resets."""
    async with serve(app) as http:
        yield http


async def stored_rows(db: AsyncSession) -> StoredRows:
    """Return every stored matrix row, freshly read, in primary-key order."""
    await db.commit()
    result = await db.execute(
        select(
            AdminRolePermission.role_type,
            AdminRolePermission.role_key,
            AdminRolePermission.permission_key,
            AdminRolePermission.allowed,
        ).order_by(
            AdminRolePermission.role_type,
            AdminRolePermission.role_key,
            AdminRolePermission.permission_key,
        )
    )
    return [(t, r, k, bool(a)) for t, r, k, a in result]


async def stored_version(db: AsyncSession) -> int | None:
    """Return the stored matrix version, freshly read; ``None`` when the row is missing."""
    await db.commit()
    return (await db.execute(select(AdminRolePermissionVersion.version))).scalar_one_or_none()


async def audit_count(db: AsyncSession) -> int:
    """Return how many audit records exist, freshly read."""
    await db.commit()
    return (await db.execute(select(func.count()).select_from(AuditEvent))).scalar_one()
