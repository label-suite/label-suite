"""Saving a task's settings (spec 03-03 §調整任務設定; design D4, D7).

The skeleton follows system-design §寫入的流程與全有或全無. The basic info is saved here while the
source files stay; ``dataset_update`` saves it together with other files (#1200).

``TaskSettingsUpdateService`` runs after ``require_permission(task.detail.edit,
conditions=(TASK_DRAFT_ONLY,))`` has granted the request and the router has read the
bounded body. Every save reads the open task, compares the ``revision`` (``409
TASK_SETTINGS_CONFLICT``), checks the content (``400 TASK_SETTINGS_INVALID``) and builds the
new ``config_payload``. When anything changed it writes the task and its next configuration
version (``TaskSettingsWriter``), reads the settings back in the same transaction and commits
last; any failure rolls all of it back. Nothing is audited (system-design §稽核). Time comes
from the injected clock, read once per save.
"""

from dataclasses import dataclass
from typing import Annotated, Any

from anyio import CapacityLimiter
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.dataset.service import (
    MAX_CONCURRENT_SCANS,
    DatasetVersionGoneError,
    check_version,
    usable_columns,
)
from app.modules.task.creation_options import TASK_CREATION_OPTIONS, TaskCreationOptions
from app.modules.task.errors import (
    TaskSettingsConflictError,
    TaskSettingsResetUnconfirmedError,
)
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.repository import TaskSettingsRepository, TaskSettingsRow
from app.modules.task.schemas import (
    TaskBasicInfoDraft,
    TaskBasicInfoImpactData,
    TaskBasicInfoUpdate,
    TaskLabelConfigUpdate,
    TaskSettingsDetailData,
)
from app.modules.task.service.basic_info import SHIPPED_RULES, impact_data, invalid_settings
from app.modules.task.service.dataset_import_plan import (
    column_needs,
    dataset_problems,
    kept_scan,
)
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.settings import TaskSettingsService, stored_settings_of
from app.modules.task.service.settings_write import (
    TaskSettingsWriter,
    new_values,
    stored_values,
)
from app.modules.task.service.task_create_payload import (
    build_config_payload,
    thread_field_map_of,
)
from app.modules.task.task_create_rules import CreateProblem, TaskCreateRules
from app.modules.task.task_dataset_rules import used_columns
from app.modules.task.task_settings_resets import ResetPlan, plan_resets
from app.modules.task.task_settings_rules import (
    SettingsSelection,
    StoredSettings,
    check_basic_info,
    check_composed_config,
    check_label_config,
    compose_config,
    config_file_name_of,
    input_columns_changed,
    order_outputs,
    updated_at_of,
)

__all__ = [
    "TaskSettingsUpdateService",
    "build_task_settings_update_service",
    "get_task_settings_update_service",
]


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
        field_order=stored.field_order,
        config_file_name=file_name,
        prefill_fields=stored.prefill_fields,
    )


def _selection(draft: TaskBasicInfoDraft) -> SettingsSelection:
    return SettingsSelection(tuple(draft.categories), draft.input_type, tuple(draft.output_types))


@dataclass(frozen=True)
class _Planned:
    """A checked basic-info save: its configuration, resets and the columns in order."""

    config: dict[str, Any]
    resets: ResetPlan
    columns: tuple[str, ...]


class TaskSettingsUpdateService:
    """Saves the sections of a task's settings; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        rules: The creation options and declarations the content is checked against.
        options: The categories and their dry-run ratios.
        roles: Reads the caller's effective roles when a write matched no row.
        reader: Reads the settings back after a save; over the same ``catalog``.
        catalog: The registered metrics and default thresholds.
        scans: The places of the scans of imported content, one limiter per process.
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
        catalog: OutputTypeCatalog,
        scans: CapacityLimiter,
        tasks: TaskSettingsRepository | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._rules = rules
        self._options = options
        self._reader = reader
        self._catalog = catalog
        self._scans = scans
        self._tasks = tasks or TaskSettingsRepository(db)
        self._writer = TaskSettingsWriter(db, self._tasks, roles)
        self._clock = clock

    async def impact(
        self, grant: AccessGrant, draft: TaskBasicInfoDraft, locale: str
    ) -> TaskBasicInfoImpactData:
        """Return what saving ``draft`` would reset, checking it as the save would.

        It reads, compares the revision and checks the content like ``update_basic_info``,
        except that it does not look at the records (a missing value, a thread field), and
        computes the resets with the same ``plan_resets``, then rolls back: nothing
        is written or committed.

        Args:
            grant: The ``task.detail.edit`` grant of the task-scoped request.
            draft: The basic info section as it would be saved.
            locale: The request's language, for the defaults of a new output type.

        Returns:
            Each value that differs after the save, with its current and later value.

        Raises:
            NotFoundError: The task does not exist or was archived.
            TaskSettingsConflictError: ``draft.revision`` is not the current one.
            TaskSettingsInvalidError: The content breaks a rule.
            Exception: Whatever the database raises, unchanged.
        """
        try:
            row, stored = await self._load(grant, draft.revision)
            planned = await self._planned(draft, row, stored, locale)
        except DatasetVersionGoneError:
            raise TaskSettingsConflictError from None
        finally:
            await self._db.rollback()
        return impact_data(planned.resets)

    async def update_basic_info(
        self, grant: AccessGrant, update: TaskBasicInfoUpdate, locale: str
    ) -> TaskSettingsDetailData:
        """Save the basic info section: name, choices, column roles, list title and thread.

        The whole configuration is composed for the new choice (``compose_config``) and
        checked again. A column that becomes an input or evidence needs a value in every
        record, and a changed thread its fields; both take a walk through the public records,
        for which the save waits for a place without a connection. When the choice resets
        other values (``plan_resets``) the save needs ``acknowledge_resets`` and writes the
        reset values with it. A name-only save writes the task without a new configuration
        version; a save that changes nothing writes nothing.

        Args:
            grant: The ``task.detail.edit`` grant of the task-scoped request.
            update: The section as sent.
            locale: The request's language, for the defaults of a new output type.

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
            TaskSettingsResetUnconfirmedError: Values would be reset and
                ``acknowledge_resets`` is not true.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        try:
            row, stored = await self._load(grant, update.revision)
            planned = await self._planned(update, row, stored, locale)
            await self._check_records(update, row, stored)
            payload = build_config_payload(
                categories=update.categories,
                input_type=update.input_type,
                config=planned.config,
                field_roles=update.field_roles,
                list_title=update.list_title,
                thread_field_map=thread_field_map_of(update.thread_fields),
                row_source=stored.row_source,
                dataset_record_count=stored.dataset_record_count,
                field_order=planned.columns,
                config_file_name=stored.config_file_name,
                prefill_fields=stored.prefill_fields,
            )
            if planned.resets.resets and not update.acknowledge_resets:
                raise TaskSettingsResetUnconfirmedError
            return await self._write(grant, row, update.name, payload, planned.resets)
        except DatasetVersionGoneError:
            await self._db.rollback()
        except BaseException:
            await self._db.rollback()
            raise
        # The files were replaced while they were looked at: say what the task is like now.
        try:
            await self._writer.explain(grant, row.id)
        finally:
            await self._db.rollback()

    async def _planned(
        self, draft: TaskBasicInfoDraft, row: TaskSettingsRow, stored: StoredSettings, locale: str
    ) -> _Planned:
        """Check all of a basic-info request that needs no record, and compose what it stores.

        Raises:
            TaskSettingsInvalidError: The task has no dataset, or the request or the composed
                configuration breaks a rule.
        """
        selection = _selection(draft)
        problems: list[CreateProblem] = []
        columns: tuple[str, ...] | None = None
        if row.dataset_version_id is None:
            problems.append(CreateProblem(("dataset",), "dataset_required"))
        else:
            columns = await usable_columns(self._db, row.dataset_version_id)
        problems.extend(
            check_basic_info(
                draft.name,
                selection,
                draft.field_roles,
                draft.list_title,
                draft.thread_fields,
                self._rules,
                columns=columns,
            )
        )
        if problems:
            raise invalid_settings(problems)
        config = compose_config(
            stored,
            selection,
            self._rules.config,
            locale,
            reset_item_names=input_columns_changed(stored.field_roles, draft.field_roles),
        )
        problems = check_composed_config(config, selection, stored, self._rules)
        if problems:
            raise invalid_settings(problems)
        resets = plan_resets(stored, selection, self._options, self._catalog)
        return _Planned(config, resets, columns or ())

    async def _check_records(
        self, update: TaskBasicInfoUpdate, row: TaskSettingsRow, stored: StoredSettings
    ) -> None:
        """Look at the imported records for what only they can tell, when there is any need.

        The transaction ends before the wait and again after the walk. A sealed version does not
        change, and whether the task does in the meantime is for the conditional write to see.

        Raises:
            TaskSettingsInvalidError: A new input or evidence column has no value somewhere, or
                a thread field occurs nowhere.
        """
        used = used_columns(update.field_roles, update.list_title, update.thread_fields)
        needs = column_needs(used)
        scan = kept_scan(stored, used, update.thread_fields, files_go=False, is_whole=True)
        if row.dataset_version_id is None or not scan.reads_values(needs):
            return
        await self._db.rollback()
        async with self._scans:
            checked = await check_version(self._db, row.dataset_version_id, needs, scan)
            await self._db.rollback()
        if checked.problems:
            raise invalid_settings(dataset_problems(checked.problems))

    async def update_label_config(
        self, grant: AccessGrant, update: TaskLabelConfigUpdate
    ) -> TaskSettingsDetailData:
        """Save the label settings section: the whole configuration and its file name.

        The configuration is checked against the stored input and output types and
        stored in the stored output order; the three choices, the sample, the target
        thresholds and the reset marks never change.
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
                raise invalid_settings(problems)
            file_name = (
                stored.config_file_name
                if update.config_file_name is None
                else config_file_name_of(update.config_file_name)
            )
            config = order_outputs(update.config, stored.selection.output_types)
            payload = _payload(stored, config, file_name)
            return await self._write(grant, row, row.name, payload, ResetPlan.keeping(stored))
        except BaseException:
            await self._db.rollback()
            raise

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
        payload: dict[str, Any],
        plan: ResetPlan,
    ) -> TaskSettingsDetailData:
        """Write the task and, when the configuration changed, a new version; commit last.

        Nothing is written when the name, the configuration and everything in ``plan`` are
        all as stored (design D7). The settings returned are read
        inside the same transaction before the commit, so a failed read-back rolls the
        write back with everything else and no error ever leaves a save behind.

        Returns:
            The settings as they stand after the save, with the new ``revision``.
        """
        values = new_values(row, name, payload, plan)
        if values == stored_values(row):
            return await self._reader.detail(grant)
        now = self._clock()
        await self._writer.update_task(grant, row, values, now)
        await self._writer.add_version(row, values, payload, now)
        data = await self._reader.detail(grant)
        await self._db.commit()
        return data


def build_task_settings_update_service(
    db: AsyncSession,
    *,
    tasks: TaskSettingsRepository | None = None,
    reader: TaskSettingsService | None = None,
    catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
    scans: CapacityLimiter | None = None,
) -> TaskSettingsUpdateService:
    """Return the service over ``db`` and the shipped configuration.

    Args:
        db: The request's session.
        tasks: A stand-in repository, for fault injection in tests; built over ``db``
            when omitted.
        reader: A stand-in settings reader, for fault injection in tests; built over
            ``db`` when omitted.
        catalog: The registered metrics and default thresholds; the shipped ones when
            omitted.
        scans: The places of the scans of imported content; a limiter of its own when omitted.
    """
    return TaskSettingsUpdateService(
        db,
        rules=SHIPPED_RULES,
        options=TASK_CREATION_OPTIONS,
        roles=TaskRoleReader(),
        reader=reader or TaskSettingsService(db, catalog=catalog),
        catalog=catalog,
        scans=scans or CapacityLimiter(MAX_CONCURRENT_SCANS),
        tasks=tasks,
    )


def get_task_settings_update_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskSettingsUpdateService:
    """FastAPI dependency: the service over the request's session and the process's limiter."""
    return build_task_settings_update_service(
        db, catalog=catalog, scans=request.app.state.dataset_scan_limiter
    )
