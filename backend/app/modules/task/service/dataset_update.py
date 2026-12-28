"""Replacing the source files of a draft task together with its basic info (#1200).

``TaskDatasetUpdateService`` runs after the route's grants: ``task.detail.edit``,
``dataset.ingestion.view`` and ``dataset.ingestion.create``, then the task is a draft.
``precheck`` compares the ``revision`` of the request's header before the router reads any of
the body, so an edit that is already out of date does not send its files for nothing. ``impact``
is asked before the files are sent: it checks all that can be told without them and says what
the save would reset, with the same ``plan_resets``.

``replace`` reads and checks everything first, with no transaction open, and stores the files.
Its transaction starts with the conditional write of the task, so the later of two people stops
before a dataset is copied; the version is written, sealed and bound, and the commit comes last
(system-design §順序與失敗時留下什麼). A failure leaves neither a row nor a file. Only when the
connection is lost during the commit is the result unknown: then the files are kept, and the
daily sweep deletes them if nothing refers to them.
"""

import uuid
from contextlib import nullcontext
from dataclasses import replace
from typing import Annotated, Any

from anyio import CapacityLimiter, to_thread
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.authz import AccessGrant, Authorizer, PermissionDeniedError, get_authorizer
from app.core.clock import Clock, utc_now
from app.core.db import bulk_write, get_db
from app.core.permissions import PermissionKey
from app.modules.dataset.service import (
    DatasetImportRefusedError,
    DatasetReplacementService,
    ImportContext,
    ImportPlan,
    PreparedImport,
    StoredFiles,
    sealed_version,
)
from app.modules.task.creation_options import TASK_CREATION_OPTIONS, TaskCreationOptions
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import TaskSettingsRepository
from app.modules.task.schemas import (
    TaskBasicInfoImpactData,
    TaskDatasetForm,
    TaskDatasetImpactDraft,
    TaskDatasetSettings,
    TaskSettingsDetailData,
)
from app.modules.task.service.basic_info import SHIPPED_RULES, impact_data, invalid_settings
from app.modules.task.service.dataset_import_plan import (
    DatasetChange,
    DatasetChangeChecker,
    dataset_problems,
    file_plans,
    selection_of,
    uploads,
)
from app.modules.task.service.dataset_removal import DatasetRemovalSender
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.settings import TaskSettingsService
from app.modules.task.service.settings_write import TaskSettingsWriter, new_values
from app.modules.task.service.task_create_files import commit_outcome_unknown
from app.modules.task.service.task_create_payload import (
    build_config_payload,
    thread_field_map_of,
)
from app.modules.task.task_create_rules import TaskCreateRules
from app.modules.task.task_settings_resets import ResetPlan, plan_resets

__all__ = ["TaskDatasetUpdateService", "get_task_dataset_update_service"]

_CELLS = (
    PermissionKey.TASK_DETAIL_EDIT,
    PermissionKey.DATASET_INGESTION_VIEW,
    PermissionKey.DATASET_INGESTION_CREATE,
)
"""What the route asked for, in its order; asked again when the change is written."""


class TaskDatasetUpdateService:
    """Checks and saves a change of a draft task's source files; commits its own transaction.

    Args:
        db: The async session of the current request.
        datasets: Takes in the new files and writes the next version.
        scans: The places of the scans of imported content, one limiter per process.
        authorizer: Reads the permission cells again when the change is written.
        reader: Reads the settings back after a save; over the same ``catalog``.
        rules: The creation options and declarations the content is checked against.
        options: The categories and their dry-run ratios.
        catalog: The registered metrics and default thresholds.
        removals: Sends what becomes of the version that was replaced.
        clock: The time of a save; read once, right before it is written.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        datasets: DatasetReplacementService,
        scans: CapacityLimiter,
        authorizer: Authorizer,
        reader: TaskSettingsService,
        rules: TaskCreateRules,
        options: TaskCreationOptions,
        catalog: OutputTypeCatalog,
        removals: DatasetRemovalSender,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._removals = removals
        self._datasets = datasets
        self._authorizer = authorizer
        self._reader = reader
        self._clock = clock
        self._options = options
        self._catalog = catalog
        self._tasks = TaskSettingsRepository(db)
        self._roles = TaskRoleReader()
        self._writer = TaskSettingsWriter(db, self._tasks, self._roles)
        self._checker = DatasetChangeChecker(
            db,
            tasks=self._tasks,
            writer=self._writer,
            imports=datasets.imports,
            scans=scans,
            rules=rules,
        )

    async def precheck(self, grant: AccessGrant, revision: str) -> None:
        """Refuse a save that is out of date already, then release the connection.

        It only tells early: the conditional write of the save is what decides.

        Args:
            grant: The grant of the task-scoped request.
            revision: The ``revision`` the caller last read.

        Raises:
            NotFoundError: The task does not exist or was archived.
            TaskSettingsConflictError: ``revision`` is not the current one, or malformed.
            ValueError: The grant is not task-scoped.
        """
        try:
            await self._checker.load(grant, revision)
        finally:
            await self._db.rollback()

    async def impact(
        self, grant: AccessGrant, draft: TaskDatasetImpactDraft, locale: str
    ) -> TaskBasicInfoImpactData:
        """Return what the save would reset, checking all that needs no file content.

        Whether the columns exist and are public is not checked: the new files are not here
        yet. Nothing is written.

        Args:
            grant: The grant of the task-scoped request.
            draft: The save without its files.
            locale: The request's language, for the defaults of a new output type.

        Returns:
            Each value that differs after the save, with its current and later value, computed
            from the kept files' records and the count the browser sent.

        Raises:
            NotFoundError: The task does not exist or was archived.
            TaskSettingsConflictError: ``draft.revision`` is not the current one.
            TaskSettingsInvalidError: The content breaks a rule.
            ValueError: The grant is not task-scoped.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        stored, count = await self._checker.announced(grant, draft, locale)
        plan = plan_resets(stored, selection_of(draft), self._options, self._catalog, count)
        return impact_data(plan)

    async def replace(
        self, grant: AccessGrant, revision: str, form: TaskDatasetForm, locale: str
    ) -> TaskSettingsDetailData:
        """Save the basic info with other source files: all of it, or nothing.

        Side effects of a save that succeeds: the task row, a configuration version when the
        configuration changed, a sealed version of the dataset bound to the task with one audit
        record, and the new files in the upload storage. What was bound before does not change.

        Args:
            grant: The grant of the task-scoped request.
            revision: The ``revision`` of the request's header.
            form: The section, the declarations and the new files, each at position 0.
            locale: The request's language, for the defaults of a new output type.

        Returns:
            The settings as stored after the save, with the platform's own record count.

        Raises:
            NotFoundError: The task is gone or archived, or the caller has no role in it now.
            PermissionDeniedError: The caller no longer leads the task or lost one of the cells.
            TaskNotDraftError: The task left draft before the write.
            TaskSettingsConflictError: ``revision`` is not the current one, or another save came
                first.
            TaskSettingsInvalidError: The section or a file breaks a rule.
            TaskSettingsResetUnconfirmedError: ``acknowledge_resets`` is not true.
            UploadStorageError, sqlalchemy.exc.SQLAlchemyError: Storing, writing or committing
                failed; nothing is kept, except the files when the result is unknown.
        """
        change = await self._checker.received(grant, revision, form, locale)
        prepared = await self._prepared(change, form)
        try:
            return await self._save(grant, change, form, prepared)
        finally:
            if prepared is not None:
                prepared.close()

    async def _prepared(
        self, change: DatasetChange, form: TaskDatasetForm
    ) -> PreparedImport | None:
        """Read and check the new files, if any; the caller closes the result.

        Raises:
            TaskSettingsInvalidError: A file cannot be used or does not fit the kept ones.
        """
        if not form.dataset_files:
            return None
        plan = ImportPlan(
            tuple(form.fields.row_source),
            file_plans(form.fields.dataset.files),
            change.needs,
            change.kept,
        )
        try:
            return await self._datasets.imports.prepare(uploads(form.dataset_files), plan)
        except DatasetImportRefusedError as error:
            problems = dataset_problems(error.problems)
        raise invalid_settings(problems)

    async def _save(
        self,
        grant: AccessGrant,
        change: DatasetChange,
        form: TaskDatasetForm,
        prepared: PreparedImport | None,
    ) -> TaskSettingsDetailData:
        """Store the new files, write everything in one transaction, then keep the files.

        The version the task had before is dealt with afterwards, by a job of its own.
        """
        stored: StoredFiles | None = None
        committing = False
        try:
            if prepared is not None:
                stored = await self._stored(change, form, prepared)
            # Copying a kept file is one statement for all its rows; see ``bulk_write``.
            async with nullcontext() if change.kept.ordinals else bulk_write(self._db):
                data = await self._write(grant, change, form, prepared, stored)
            committing = True
            await self._db.commit()
        except BaseException as exc:
            try:
                await self._db.rollback()
            finally:
                if stored is not None and not (committing and commit_outcome_unknown(exc)):
                    await to_thread.run_sync(stored.discard)
            raise
        if stored is not None:
            await to_thread.run_sync(stored.retain)
        if change.row.dataset_version_id is not None:
            await self._removals.send(change.row.dataset_version_id)
        return data

    async def _stored(
        self, change: DatasetChange, form: TaskDatasetForm, prepared: PreparedImport
    ) -> StoredFiles:
        try:
            return await self._datasets.imports.store(
                prepared, uploads(form.review_evidence), change.kept.dataset_id
            )
        except DatasetImportRefusedError as error:
            problems = dataset_problems(error.problems)
        raise invalid_settings(problems)

    async def _write(
        self,
        grant: AccessGrant,
        change: DatasetChange,
        form: TaskDatasetForm,
        prepared: PreparedImport | None,
        stored: StoredFiles | None,
    ) -> TaskSettingsDetailData:
        """Write the task, its configuration and its dataset; commits nothing.

        The first statement decides who wins, and what the caller may do is read after it:
        SQLite cannot turn a transaction that has read into a writing one while others write.
        """
        row, principal = change.row, grant.principal
        payload, resets = self._after(change, form.fields, prepared)
        # Always a version of its own, also when the settings stay the same: what a list is
        # searched by is stored under the version, so one never stands for two datasets.
        values = replace(
            new_values(row, form.fields.name, payload, resets), config_version_id=uuid.uuid4()
        )
        now = self._clock()
        await self._writer.update_task(grant, row, values, now)
        await self._still_allowed(grant, row.id)
        await self._writer.add_version(row, values, payload, now)
        actor = AuditActor.user(principal.user_id, principal.role)
        version = await self._datasets.replace_files(
            self._db,
            change.kept,
            prepared,
            stored,
            ImportContext(principal.user_id, actor, row.id, now),
        )
        bound = await self._tasks.bind_dataset(
            row.id,
            version.version_id,
            sealed_version(version.version_id),
            expected=row.dataset_version_id,
        )
        if not bound:
            raise RuntimeError("dataset_version_not_bound")
        return await self._reader.detail(grant)

    def _after(
        self, change: DatasetChange, fields: TaskDatasetSettings, prepared: PreparedImport | None
    ) -> tuple[dict[str, Any], ResetPlan]:
        """Return the configuration to store and the resets, with the platform's own count."""
        count = change.kept.record_count + (0 if prepared is None else prepared.item_count)
        order = change.columns or (() if prepared is None else prepared.public_columns)
        payload = build_config_payload(
            categories=fields.categories,
            input_type=fields.input_type,
            config=change.config,
            field_roles=fields.field_roles,
            list_title=fields.list_title,
            thread_field_map=thread_field_map_of(fields.thread_fields),
            row_source=fields.row_source,
            dataset_record_count=count,
            field_order=order,
            config_file_name=change.stored.config_file_name,
            prefill_fields=change.stored.prefill_fields,
        )
        resets = plan_resets(
            change.stored, selection_of(fields), self._options, self._catalog, count
        )
        return payload, resets

    async def _still_allowed(self, grant: AccessGrant, task_id: uuid.UUID) -> None:
        """Ask for the route's cells again: the files may have taken minutes to arrive.

        Raises:
            PermissionDeniedError: One of them was turned off.
        """
        held = await self._roles.active_roles(self._db, task_id, grant.principal.user_id)
        for key in _CELLS:
            cells = await self._authorizer.task_cells(key, self._db)
            if not cells.allows(held):
                raise PermissionDeniedError


def get_task_dataset_update_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskDatasetUpdateService:
    """FastAPI dependency: the service over the request's session and the process's services."""
    return TaskDatasetUpdateService(
        db,
        datasets=request.app.state.dataset_replacement_service,
        scans=request.app.state.dataset_scan_limiter,
        authorizer=authorizer,
        reader=TaskSettingsService(db, catalog=catalog),
        rules=SHIPPED_RULES,
        options=TASK_CREATION_OPTIONS,
        catalog=catalog,
        removals=DatasetRemovalSender(request.app.state.celery_app),
    )
