"""Replacing the source files of a draft task together with its basic info (#1200).

``TaskDatasetUpdateService`` runs after the route's grants: ``task.detail.edit``,
``dataset.ingestion.view`` and ``dataset.ingestion.create``, then the task is a draft.
``precheck`` compares the ``revision`` of the request's header before the router reads any of
the body, so an edit that is already out of date does not send its files for nothing. ``impact``
is asked before the files are sent: it checks all that can be told without them and says what
the save would reset, with the same ``plan_resets``.
"""

import uuid
from collections.abc import Sequence
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.dataset.service import KeptFiles, check_totals, kept_files
from app.modules.task.creation_options import TASK_CREATION_OPTIONS, TaskCreationOptions
from app.modules.task.errors import TaskSettingsConflictError
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import TaskSettingsRepository, TaskSettingsRow
from app.modules.task.schemas import (
    TaskBasicInfoImpactData,
    TaskDatasetImpactDraft,
    TaskDatasetSettings,
)
from app.modules.task.service.basic_info import SHIPPED_RULES, impact_data, invalid_settings
from app.modules.task.service.settings import stored_settings_of
from app.modules.task.task_create_rules import CreateProblem, Path, TaskCreateRules
from app.modules.task.task_dataset_rules import check_dataset_change
from app.modules.task.task_settings_resets import plan_resets
from app.modules.task.task_settings_rules import (
    SettingsSelection,
    StoredSettings,
    check_basic_info,
    check_config,
    compose_config,
    input_columns_changed,
    updated_at_of,
)

__all__ = ["TaskDatasetUpdateService", "get_task_dataset_update_service"]


def _task_id(grant: AccessGrant) -> uuid.UUID:
    if grant.task_id is None:
        raise ValueError("replacing a dataset needs a task-scoped grant")
    return grant.task_id


def _selection(fields: TaskDatasetSettings) -> SettingsSelection:
    return SettingsSelection(
        tuple(fields.categories), fields.input_type, tuple(fields.output_types)
    )


class TaskDatasetUpdateService:
    """Checks and saves a change of a draft task's source files.

    Args:
        db: The async session of the current request.
        rules: The creation options and declarations the content is checked against.
        options: The categories and their dry-run ratios.
        catalog: The registered metrics and default thresholds.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        rules: TaskCreateRules,
        options: TaskCreationOptions,
        catalog: OutputTypeCatalog,
    ) -> None:
        self._db = db
        self._rules = rules
        self._options = options
        self._catalog = catalog
        self._tasks = TaskSettingsRepository(db)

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
            await self._load(_task_id(grant), revision)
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
        change = draft.dataset
        try:
            row, stored = await self._load(_task_id(grant), draft.revision)
            kept = await kept_files(self._db, row.dataset_version_id, change.kept_sources)
        finally:
            await self._db.rollback()
        problems = self._check(
            draft, stored, kept, change.kept_sources, change.new_file_count, path=()
        )
        if change.kept_sources or change.new_file_count:
            totals = check_totals(
                kept, change.new_file_count, change.new_byte_size, change.new_record_count
            )
            problems += [CreateProblem(("dataset",), problem.code) for problem in totals]
        if problems:
            raise invalid_settings(problems)
        self._composed(draft, stored, kept, locale)
        plan = plan_resets(
            stored,
            _selection(draft),
            self._options,
            self._catalog,
            kept.record_count + change.new_record_count,
        )
        return impact_data(plan)

    async def _load(
        self, task_id: uuid.UUID, revision: str
    ) -> tuple[TaskSettingsRow, StoredSettings]:
        row = await self._tasks.find_settings(task_id)
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError
        return row, stored_settings_of(row)

    def _check(
        self,
        fields: TaskDatasetSettings,
        stored: StoredSettings,
        kept: KeptFiles,
        kept_sources: Sequence[int],
        new_file_count: int,
        *,
        path: Path,
        columns: tuple[str, ...] | None = None,
    ) -> list[CreateProblem]:
        """Return what is wrong with the section itself and with which files it keeps."""
        problems = check_basic_info(
            fields.name,
            _selection(fields),
            fields.field_roles,
            fields.list_title,
            fields.thread_fields,
            self._rules,
            columns=columns,
            path=path,
        )
        return problems + check_dataset_change(
            kept_sources,
            kept.ordinals,
            kept.source_count,
            new_file_count,
            same_row_source=fields.row_source == stored.row_source,
            path=path,
        )

    def _composed(
        self, fields: TaskDatasetSettings, stored: StoredSettings, kept: KeptFiles, locale: str
    ) -> dict[str, Any]:
        """Return the configuration after the save; other items or files take the names along.

        Raises:
            TaskSettingsInvalidError: It breaks a rule.
        """
        selection = _selection(fields)
        config = compose_config(
            stored,
            selection,
            self._rules.config,
            locale,
            reset_item_names=(
                len(kept.ordinals) < kept.source_count
                or input_columns_changed(stored.field_roles, fields.field_roles)
            ),
        )
        problems = check_config(config, selection, self._rules)
        if problems:
            raise invalid_settings(problems)
        return config


def get_task_dataset_update_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskDatasetUpdateService:
    """FastAPI dependency: the service over the request's session."""
    return TaskDatasetUpdateService(
        db, rules=SHIPPED_RULES, options=TASK_CREATION_OPTIONS, catalog=catalog
    )
