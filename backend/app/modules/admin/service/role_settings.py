"""Reading and saving the role permission matrix (spec 06-02; role-settings design D1-D6).

``RoleSettingsService`` reads the whole stored matrix and refuses it as a whole when it
cannot be trusted (``409 ADMIN_ROLE_MATRIX_STORED_INVALID``, one WARNING with counts only,
nothing written). The version row going missing after authorization is refused like
authorization step 3 refuses it: ``403 PERMISSION_DENIED`` with one WARNING (Q9).

A save runs in the order of design D2: the five rejection conditions (``400``, before
the database is touched), the version lock (``409 ADMIN_ROLE_MATRIX_CONFLICT``), the
trust check on the rows re-read under the lock, then the difference. Only a save with a
difference writes: the changed cells, the version plus one and one
``role_permission.updated`` audit record, in one transaction the service commits.
"""

import logging
from collections.abc import Awaitable, Mapping
from datetime import datetime
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder, AuditValue
from app.core.auth import Principal
from app.core.authz import PermissionDeniedError
from app.core.clock import Clock, utc_now
from app.core.db import get_db, is_write_conflict
from app.core.permissions import PERMISSION_REGISTRY, PermissionKey
from app.core.schemas import ErrorDetail
from app.modules.admin.repository import AdminRolePermissionRepository
from app.modules.admin.schemas import (
    PermissionKeyData,
    RoleMatrixCellData,
    RoleMatrixData,
    RoleMatrixRoleData,
    RoleMatrixUpdateData,
    RoleMatrixUpdateRequest,
)
from app.modules.admin.service.errors import (
    RoleMatrixConflictError,
    RoleMatrixInvalidError,
    RoleMatrixStoredInvalidError,
)
from app.modules.admin.service.matrix_rules import (
    MATRIX_ROLES,
    ROLE_LAYERS,
    CellChange,
    CellRef,
    InvalidCell,
    InvalidReason,
    StoredCell,
    StoredCheck,
    check_stored,
    check_submission,
    diff_cells,
    display_order,
    ordered_keys,
)

__all__ = [
    "MATRIX_AUDIT_ACTION",
    "MATRIX_TARGET_ID",
    "MATRIX_TARGET_TYPE",
    "RoleSettingsService",
    "get_role_settings_service",
]

logger = logging.getLogger(__name__)

MATRIX_AUDIT_ACTION = "role_permission.updated"
MATRIX_TARGET_TYPE = "role_permission_matrix"
MATRIX_TARGET_ID = "1"
"""The version row's ``id``: the one matrix every audit record of a save is about."""

_INVALID_MESSAGES: Mapping[InvalidReason, str] = {
    "unknown_key": "This permission key is not recognised.",
    "cross_layer": "This role cannot hold this permission key.",
    "duplicate": "This cell is sent more than once.",
    "missing": "This cell is missing.",
    "fixed_cell": "This cell is fixed and cannot be changed.",
}
"""The fixed English message of each rejection; none repeats a submitted value."""


def _matrix_data(version: int, cells: Mapping[CellRef, bool]) -> RoleMatrixData:
    """Build the response shape of a trusted matrix, every list in display order.

    A trusted matrix holds whitelisted keys and the five roles only, so every key and
    role converts.
    """
    ordered = sorted(cells.items(), key=lambda item: display_order(*item[0]))
    return RoleMatrixData(
        version=version,
        roles=[RoleMatrixRoleData(key=role, layer=layer) for role, layer in ROLE_LAYERS.items()],
        keys=[
            PermissionKeyData(
                key=spec.key.value, layer=spec.layer, section=spec.section, enabled=spec.enabled
            )
            for spec in ordered_keys()
        ],
        cells=[
            RoleMatrixCellData(
                role_key=MATRIX_ROLES[role],
                permission_key=key,
                allowed=allowed,
                fixed=role in PERMISSION_REGISTRY[PermissionKey(key)].fixed,
            )
            for (role, key), allowed in ordered
        ],
    )


def _log_untrusted(check: StoredCheck) -> None:
    logger.warning(
        "roleMatrix=stored_invalid unknownKeys=%d fixedCells=%d missing=%d misplaced=%d",
        check.unknown_keys,
        check.fixed_violations,
        check.missing,
        check.misplaced,
    )


def _version_missing() -> PermissionDeniedError:
    logger.warning("roleMatrix=version_missing")
    return PermissionDeniedError(already_logged=True)


def _detail(cell: InvalidCell) -> ErrorDetail:
    return ErrorDetail(
        location="body",
        field=f"cells.{cell.role_key}.{cell.permission_key}",
        code=cell.reason,
        message=_INVALID_MESSAGES[cell.reason],
    )


def _audit_cells(changes: tuple[CellChange, ...]) -> list[AuditValue]:
    return [
        {"role": c.role_key, "key": c.permission_key, "before": c.before, "after": c.after}
        for c in changes
    ]


class RoleSettingsService:
    """Reads and saves the role permission matrix for the role settings page.

    Args:
        db: The request's session; a save commits or rolls it back.
        matrix: The matrix repository; one over ``db`` when ``None``.
        recorder: The audit recorder; the shipped registry's when ``None``.
        clock: Where a save reads the time once (backend-agent-rules B13).
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        matrix: AdminRolePermissionRepository | None = None,
        recorder: AuditRecorder | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._matrix = matrix or AdminRolePermissionRepository(db)
        self._recorder = recorder or AuditRecorder()
        self._clock = clock

    async def _trusted_cells(self) -> Mapping[CellRef, bool]:
        rows = await self._matrix.all_cells()
        check = check_stored(StoredCell(*row) for row in rows)
        if not check.trusted():
            _log_untrusted(check)
            raise RoleMatrixStoredInvalidError(already_logged=True)
        return check.cells

    async def get_matrix(self) -> RoleMatrixData:
        """Return the whole stored matrix; only reads, never commits.

        Returns:
            The version, the five roles, the 24 keys and every stored applicable cell.

        Raises:
            PermissionDeniedError: The version row is missing (logged as one WARNING).
            RoleMatrixStoredInvalidError: The stored matrix cannot be trusted (logged as
                one WARNING with counts only); nothing is returned or written.
        """
        version = await self._matrix.get_version()
        if version is None:
            raise _version_missing()
        return _matrix_data(version, await self._trusted_cells())

    async def save_matrix(
        self, principal: Principal, request: RoleMatrixUpdateRequest
    ) -> RoleMatrixUpdateData:
        """Save a whole matrix against the version it was read at.

        Args:
            principal: The caller, recorded as the audit actor.
            request: The version that was read and the cells to keep; a pending key's
                cells may be left out and keep their stored values.

        Returns:
            ``changed`` and the matrix after the save; the version is one higher only
            when something changed.

        Side effects:
            With a difference: the changed cells, the version and one audit record in
            one commit. Without one: a rollback and nothing written.

        Raises:
            RoleMatrixInvalidError: A rejection condition holds; ``errors`` names each
                refused cell in display order, and the database was not touched.
            RoleMatrixConflictError: The version is not the current one, or another
                save holds the lock.
            PermissionDeniedError: The version row went missing after authorization.
            RoleMatrixStoredInvalidError: The rows re-read under the lock cannot be
                trusted.
            AuditEntryError: The audit entry broke its registration (a server fault);
                the whole save is rolled back.
        """
        now = self._clock()
        check = check_submission(request.cells)
        if check.invalid:
            raise RoleMatrixInvalidError(errors=[_detail(cell) for cell in check.invalid])
        return await self._run(self._save(principal, request.version, check.cells, now))

    async def _run[T](self, step: Awaitable[T]) -> T:
        """Await ``step``; on any failure roll back, and turn a write conflict into ``409``."""
        try:
            return await step
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise RoleMatrixConflictError from None
            raise

    async def _save(
        self,
        principal: Principal,
        expected: int,
        submitted: Mapping[CellRef, bool],
        now: datetime,
    ) -> RoleMatrixUpdateData:
        if not await self._matrix.lock_version(expected):
            if await self._matrix.get_version() is None:
                raise _version_missing()
            raise RoleMatrixConflictError
        stored = await self._trusted_cells()
        changes = diff_cells(stored, submitted)
        if not changes:
            await self._db.rollback()
            return RoleMatrixUpdateData(changed=False, matrix=_matrix_data(expected, stored))
        for change in changes:
            role_type = ROLE_LAYERS[MATRIX_ROLES[change.role_key]]
            written = await self._matrix.set_allowed(
                role_type, change.role_key, change.permission_key, change.after, now
            )
            if not written:
                raise RuntimeError("a matrix row changed while the version was locked")
        if not await self._matrix.bump_version(expected, now):
            raise RuntimeError("the matrix version changed while it was locked")
        self._recorder.record(
            self._db,
            AuditEntry(
                action=MATRIX_AUDIT_ACTION,
                target_type=MATRIX_TARGET_TYPE,
                target_id=MATRIX_TARGET_ID,
                actor=AuditActor.user(principal.user_id, principal.role),
                before={"version": expected},
                after={"version": expected + 1},
                details={"cells": _audit_cells(changes)},
            ),
        )
        await self._db.commit()
        saved = {**stored, **{(c.role_key, c.permission_key): c.after for c in changes}}
        return RoleMatrixUpdateData(changed=True, matrix=_matrix_data(expected + 1, saved))


def get_role_settings_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleSettingsService:
    """FastAPI dependency: a ``RoleSettingsService`` over the request's session."""
    return RoleSettingsService(db)
