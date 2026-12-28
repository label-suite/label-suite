"""The conditional write every save of the basic info and the label settings shares (design D4).

``TaskSettingsWriter`` writes the task in one ``UPDATE`` that decides and writes together, and
explains why when it matched no row. It never commits: the service that saves owns the
transaction. Replacing the source files starts its transaction with the same write, so the
later of two people stops before a dataset is copied (#1200).
"""

import uuid
from collections.abc import Mapping
from datetime import datetime
from typing import Any, NoReturn

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.modules.task.errors import TaskNotDraftError
from app.modules.task.repository import (
    TaskCurrentValues,
    TaskSettingsRepository,
    TaskSettingsRow,
)
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.settings import stored_settings_of
from app.modules.task.service.task_create_payload import content_digest
from app.modules.task.task_settings_resets import ResetPlan

__all__ = ["TaskSettingsWriter", "new_values", "stored_values"]

_DRAFT = frozenset({"draft"})
"""The statuses these saves accept."""


def stored_values(row: TaskSettingsRow) -> TaskCurrentValues:
    """Return what the task row holds now."""
    return TaskCurrentValues(
        name=row.name,
        config_version_id=row.config_version_id,
        sampling_value=row.sampling_value,
        reset_setting_keys=row.reset_setting_keys,
        agreement_overrides=row.agreement_overrides,
    )


def new_values(
    row: TaskSettingsRow, name: str, payload: Mapping[str, Any], plan: ResetPlan
) -> TaskCurrentValues:
    """Return what a save writes on the task row, with a new version ID for another payload.

    ``payload`` is compared with what the stored version reads as, so an old one that differs
    only in a switch that cannot be turned off is not another payload.
    """
    unchanged = payload == stored_settings_of(row).payload
    return TaskCurrentValues(
        name=name,
        config_version_id=row.config_version_id if unchanged else uuid.uuid4(),
        sampling_value=plan.sampling_value,
        reset_setting_keys=plan.reset_setting_keys,
        agreement_overrides=plan.agreement_overrides,
    )


class TaskSettingsWriter:
    """Writes the task row and its configuration versions; never commits.

    Args:
        db: The session of the save.
        tasks: Writes the task; over the same session.
        roles: Reads the caller's effective roles when the write matched no row.
    """

    def __init__(
        self, db: AsyncSession, tasks: TaskSettingsRepository, roles: TaskRoleReader
    ) -> None:
        self._db = db
        self._tasks = tasks
        self._roles = roles

    async def update_task(
        self, grant: AccessGrant, row: TaskSettingsRow, values: TaskCurrentValues, now: datetime
    ) -> None:
        """Write ``values`` while the task is still as ``row`` read it and the caller leads it.

        Raises:
            NotFoundError: The task is gone or archived, or the caller has no role in it.
            PermissionDeniedError: The caller is no longer its project leader.
            TaskNotDraftError: The task left draft.
            TaskSettingsConflictError: Another save came first.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        written = await self._tasks.update_current(
            row.id,
            expected_updated_at=row.updated_at,
            leader_user_id=grant.principal.user_id,
            values=values,
            now=now,
        )
        if not written:
            await self.explain(grant, row.id)

    async def explain(self, grant: AccessGrant, task_id: uuid.UUID) -> NoReturn:
        """Raise the error that says why the task is not as the caller read it.

        Raises:
            NotFoundError, PermissionDeniedError, TaskNotDraftError, TaskSettingsConflictError:
                As ``update_task``; the last one when none of the others holds.
        """
        await explain_refusal(
            self._db,
            self._roles,
            grant.principal,
            task_id,
            allowed=_DRAFT,
            refusal=TaskNotDraftError,
        )

    async def explain_replaced(self, grant: AccessGrant, task_id: uuid.UUID) -> NoReturn:
        """Say what the task is like now that its files were replaced while they were read.

        It ends the transaction of the reads before it and its own.

        Raises:
            AppError: As ``explain``.
        """
        await self._db.rollback()
        try:
            await self.explain(grant, task_id)
        finally:
            await self._db.rollback()

    async def add_version(
        self,
        row: TaskSettingsRow,
        values: TaskCurrentValues,
        payload: Mapping[str, Any],
        now: datetime,
    ) -> None:
        """Add the configuration version ``values`` points at, unless it is the stored one.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        if values.config_version_id != row.config_version_id:
            await self._tasks.add_config_version(
                row.id,
                version_id=values.config_version_id,
                payload=payload,
                digest=content_digest(payload),
                now=now,
            )
