"""Saving a task's settings (spec 03-03 §調整任務設定; design D4, D7).

The skeleton follows system-design §寫入的流程與全有或全無.

``TaskSettingsUpdateService`` runs after ``require_permission(task.detail.edit,
conditions=(TASK_DRAFT_ONLY,))`` has granted the request and the router has read the
bounded body. Every save follows one skeleton: read the open task and its current
configuration, compare the ``revision`` (``409 TASK_SETTINGS_CONFLICT``), check the
content (``400 TASK_SETTINGS_INVALID``), build the new ``config_payload``, write nothing
when nothing changed, and otherwise write the task in one conditional ``UPDATE`` and add a
configuration version when the configuration changed. When the conditional write matches
no row, a second read tells why (``_refusal``). The service owns the transaction: it
commits a write and rolls back on any failure, so a refused save writes nothing. Nothing is
audited (system-design §稽核). Time comes from the injected clock, read once per save.
"""

import uuid
from typing import Annotated, Any, NoReturn

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant, PermissionDeniedError
from app.core.clock import Clock, utc_now
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.creation_options import TASK_CREATION_OPTIONS, TaskCreationOptions
from app.modules.task.errors import (
    TaskNotDraftError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import (
    TaskCurrentValues,
    TaskRepository,
    TaskSettingsRepository,
    TaskSettingsRow,
)
from app.modules.task.schemas import TaskLabelConfigUpdate, TaskSettingsDetailData
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.settings import TaskSettingsService, stored_settings_of
from app.modules.task.service.task_create_payload import build_config_payload, content_digest
from app.modules.task.task_create_rules import CreateProblem, TaskCreateRules
from app.modules.task.task_settings_rules import (
    StoredSettings,
    check_label_config,
    config_file_name_of,
    order_outputs,
    updated_at_of,
)

__all__ = [
    "TaskSettingsUpdateService",
    "build_task_settings_update_service",
    "get_task_settings_update_service",
]

_SHIPPED_RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
"""The rules over the shipped configuration, built once when the module is imported."""


def _invalid(problems: list[CreateProblem]) -> TaskSettingsInvalidError:
    return TaskSettingsInvalidError(errors=problem_details(problems))


def _payload(
    stored: StoredSettings, config: dict[str, Any], file_name: str | None
) -> dict[str, Any]:
    """Return ``config_payload`` with ``config`` and every other stored value kept."""
    selection = stored.selection
    return build_config_payload(
        categories=selection.categories,
        input_type=selection.input_type,
        config=config,
        field_roles=stored.field_roles,
        list_title=stored.list_title,
        thread_field_map=stored.thread_field_map,
        row_source=stored.row_source,
        dataset_record_count=stored.dataset_record_count,
        config_file_name=file_name,
    )


class TaskSettingsUpdateService:
    """Saves the sections of a task's settings; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        rules: The creation options and declarations the content is checked against.
        options: The categories and their dry-run ratios.
        roles: Reads the caller's effective roles when a write matched no row.
        reader: Reads the settings back after a save.
        tasks: Reads and writes the task; built over ``db`` when omitted.
        clock: The time of a save; read once per save.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        rules: TaskCreateRules,
        options: TaskCreationOptions,
        roles: TaskRoleReader,
        reader: TaskSettingsService,
        tasks: TaskSettingsRepository | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._rules = rules
        self._options = options
        self._roles = roles
        self._reader = reader
        self._tasks = tasks or TaskSettingsRepository(db)
        self._clock = clock

    async def update_label_config(
        self, grant: AccessGrant, update: TaskLabelConfigUpdate
    ) -> TaskSettingsDetailData:
        """Save the label settings section: the whole configuration and its file name.

        The configuration is checked against the stored input and output types and
        stored in the stored output order; the three choices and the sample never change.
        ``config_file_name`` keeps only its last path segment; ``None`` keeps the stored
        one. A save that changes nothing writes nothing.

        Args:
            grant: The ``task.detail.edit`` grant of the task-scoped request.
            update: The section as sent.

        Returns:
            The settings as stored after the save, with the new ``revision``.

        Raises:
            NotFoundError: The task does not exist or was archived, or the caller lost
                every effective role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskNotDraftError: The task left draft before the write.
            TaskSettingsConflictError: ``update.revision`` is not the current one, or
                another save came first.
            TaskSettingsInvalidError: The content breaks a rule.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            row, stored = await self._load(grant, update.revision)
            problems = check_label_config(
                update.config, update.config_file_name, stored, self._rules
            )
            if problems:
                raise _invalid(problems)
            file_name = (
                stored.config_file_name
                if update.config_file_name is None
                else config_file_name_of(update.config_file_name)
            )
            config = order_outputs(update.config, stored.selection.output_types)
            await self._write(
                grant, row, row.name, row.sampling_value, _payload(stored, config, file_name)
            )
        except BaseException:
            await self._db.rollback()
            raise
        return await self._reader.detail(grant)

    async def _load(
        self, grant: AccessGrant, revision: str
    ) -> tuple[TaskSettingsRow, StoredSettings]:
        """Read the open task and refuse a ``revision`` that is not its current one."""
        if grant.task_id is None:
            raise ValueError("the task settings need a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError
        return row, stored_settings_of(row)

    async def _write(
        self,
        grant: AccessGrant,
        row: TaskSettingsRow,
        name: str,
        sampling_value: int,
        payload: dict[str, Any],
    ) -> None:
        """Write the task and, when the configuration changed, a new version; commit.

        Nothing is written when the name, the sample and the configuration are all as
        stored (design D7).
        """
        changed = payload != row.config_payload
        if not changed and name == row.name and sampling_value == row.sampling_value:
            return
        now = self._clock()
        version_id = uuid.uuid4() if changed else row.config_version_id
        values = TaskCurrentValues(name, version_id, sampling_value)
        written = await self._tasks.update_current(
            row.id,
            expected_updated_at=row.updated_at,
            leader_user_id=grant.principal.user_id,
            values=values,
            now=now,
        )
        if not written:
            await self._refusal(grant, row.id)
        if changed:
            await self._tasks.add_config_version(
                row.id,
                version_id=version_id,
                payload=payload,
                digest=content_digest(payload),
                now=now,
            )
        await self._db.commit()

    async def _refusal(self, grant: AccessGrant, task_id: uuid.UUID) -> NoReturn:
        """Raise the error that explains why the conditional write changed no row."""
        task = await TaskRepository(self._db).find_for_archive(task_id)
        if task is None:
            raise NotFoundError
        roles = await self._roles.active_roles(self._db, task_id, grant.principal.user_id)
        if not roles:
            raise NotFoundError
        if "project_leader" not in roles:
            raise PermissionDeniedError
        if task.status != "draft":
            raise TaskNotDraftError
        raise TaskSettingsConflictError


def build_task_settings_update_service(
    db: AsyncSession, *, tasks: TaskSettingsRepository | None = None
) -> TaskSettingsUpdateService:
    """Return the service over ``db`` and the shipped configuration.

    Args:
        db: The request's session.
        tasks: A stand-in repository, for fault injection in tests; built over ``db``
            when omitted.
    """
    return TaskSettingsUpdateService(
        db,
        rules=_SHIPPED_RULES,
        options=TASK_CREATION_OPTIONS,
        roles=TaskRoleReader(),
        reader=TaskSettingsService(db),
        tasks=tasks,
    )


def get_task_settings_update_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskSettingsUpdateService:
    """FastAPI dependency: a ``TaskSettingsUpdateService`` over the request's session."""
    return build_task_settings_update_service(db)
