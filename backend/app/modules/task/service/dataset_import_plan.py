"""Turning what a request says of source files into an import, and its problems back (#1200).

Creating a task and replacing the files of a draft declare the files, their classification and
their reviews the same way. The dataset module gets columns, places and files, without a word
about the kind of the task (Hard Rule 5). ``DatasetChangeChecker`` checks a change of a draft's
files as far as that goes without reading a new one, before and after they are sent.
"""

import uuid
from collections.abc import Sequence
from contextlib import nullcontext
from dataclasses import dataclass, field
from typing import Any

from anyio import CapacityLimiter
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.errors import NotFoundError
from app.modules.dataset.service import (
    ColumnNeeds,
    DatasetImportService,
    DatasetProblem,
    DatasetVersionGoneError,
    FileClassification,
    FilePlan,
    FileReview,
    ImportPlan,
    KeptFiles,
    KeptScan,
    NamedColumn,
    NestedFields,
    UploadedFile,
    check_kept,
    check_totals,
    kept_files,
    usable_columns,
)
from app.modules.task.errors import (
    TaskSettingsConflictError,
    TaskSettingsResetUnconfirmedError,
)
from app.modules.task.repository import TaskSettingsRepository, TaskSettingsRow
from app.modules.task.schemas import (
    TaskCreateDatasetFile,
    TaskCreateDatasetFileFields,
    TaskDatasetForm,
    TaskDatasetImpactDraft,
    TaskDatasetSettings,
    TaskThreadFields,
)
from app.modules.task.service.basic_info import invalid_settings
from app.modules.task.service.settings import stored_settings_of
from app.modules.task.service.settings_write import TaskSettingsWriter
from app.modules.task.service.task_create_payload import thread_field_map_of
from app.modules.task.task_create_rules import CreateProblem, Path, TaskCreateRules
from app.modules.task.task_dataset_rules import (
    FILLED_ROLES,
    ColumnUse,
    UsedColumns,
    check_dataset_change,
    check_dataset_parts,
    request_path,
    used_columns,
)
from app.modules.task.task_settings_rules import (
    SettingsSelection,
    StoredSettings,
    check_basic_info,
    check_composed_config,
    compose_config,
    input_columns_changed,
    updated_at_of,
)

__all__ = [
    "DatasetChange",
    "DatasetChangeChecker",
    "column_needs",
    "dataset_problems",
    "file_plans",
    "kept_scan",
    "selection_of",
    "uploads",
]

_PAYLOAD: Path = ("payload",)


def _named(uses: Sequence[ColumnUse]) -> tuple[NamedColumn, ...]:
    return tuple(NamedColumn(use.path, use.name) for use in uses)


def column_needs(used: UsedColumns) -> ColumnNeeds:
    """Return what the files must have for the columns a request uses."""
    fields = _named(used.thread_fields)
    return ColumnNeeds(
        existing=_named(used.columns),
        nested=None if used.thread is None else NestedFields(used.thread, fields),
        public=used.public,
        filled=frozenset(use.name for use in used.filled),
    )


def kept_scan(
    stored: StoredSettings,
    used: UsedColumns,
    thread: TaskThreadFields | None,
    *,
    files_go: bool,
    is_whole: bool,
) -> KeptScan:
    """Return what the records imported before have to be asked for a save.

    Args:
        stored: The settings as stored. A column that is an input or evidence there had a value
            everywhere when it became one, so it is not looked at again.
        used: The columns the save uses.
        thread: The thread column and its fields as sent. Unless they differ from the stored
            ones, each is known to occur.
        files_go: A file goes, so whether they still occur is open again.
        is_whole: No new file follows.
    """
    is_open = files_go or thread_field_map_of(thread) != stored.thread_field_map
    before = {name for name, role in stored.field_roles.items() if role in FILLED_ROLES}
    return KeptScan(
        filled=_named([use for use in used.filled if use.name not in before]),
        known_nested=(None if is_open else frozenset(use.name for use in used.thread_fields)),
        is_whole=is_whole,
    )


def uploads(files: Sequence[TaskCreateDatasetFile]) -> list[UploadedFile]:
    """Return the received files as the dataset module takes them."""
    return [UploadedFile(f.filename, f.stream, f.byte_size, f.sha256) for f in files]


def file_plans(declared: Sequence[TaskCreateDatasetFileFields]) -> tuple[FilePlan, ...]:
    """Return the classification and the review of every new file, in source order."""
    return tuple(
        FilePlan(
            FileClassification(
                public=tuple(file.classification.public),
                answer=tuple(file.classification.answer),
                split=tuple(file.classification.split),
                other=tuple(file.classification.other),
            ),
            FileReview(file.review.outcome, file.review.basis),
            file.review.evidence_index,
        )
        for file in declared
    )


def dataset_problems(problems: Sequence[DatasetProblem]) -> list[CreateProblem]:
    """Return the dataset module's problems at their places in the request."""
    return [CreateProblem(request_path(problem.path), problem.code) for problem in problems]


def _task_id(grant: AccessGrant) -> uuid.UUID:
    if grant.task_id is None:
        raise ValueError("replacing a dataset needs a task-scoped grant")
    return grant.task_id


def selection_of(fields: TaskDatasetSettings) -> SettingsSelection:
    """Return the three choices of a request that changes the files."""
    return SettingsSelection(
        tuple(fields.categories), fields.input_type, tuple(fields.output_types)
    )


@dataclass(frozen=True)
class DatasetChange:
    """A change whose section, kept files and declarations passed; the new files are not read.

    Attributes:
        row: The task as read; the write only happens while it is still like that.
        stored: Its settings.
        kept: The imported files that stay.
        columns: Their public columns in order; empty when none has a record.
        config: The configuration after the save.
        needs: What the task needs of the columns.
    """

    row: TaskSettingsRow
    stored: StoredSettings
    kept: KeptFiles
    columns: tuple[str, ...] = field(repr=False)
    config: dict[str, Any] = field(repr=False)
    needs: ColumnNeeds


class DatasetChangeChecker:
    """Checks a change of a draft's source files; writes nothing.

    Args:
        db: The async session of the request; every check ends in a rollback.
        tasks: Reads the task; over the same session.
        writer: Says why the task is not as the caller read it.
        imports: Checks the new files' declarations.
        scans: The places of the scans of imported content, one limiter per process.
        rules: The creation options and declarations the content is checked against.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        tasks: TaskSettingsRepository,
        writer: TaskSettingsWriter,
        imports: DatasetImportService,
        scans: CapacityLimiter,
        rules: TaskCreateRules,
    ) -> None:
        self._db = db
        self._tasks = tasks
        self._writer = writer
        self._imports = imports
        self._scans = scans
        self._rules = rules

    async def announced(
        self, grant: AccessGrant, draft: TaskDatasetImpactDraft, locale: str
    ) -> tuple[StoredSettings, int]:
        """Check a change whose files are not sent yet; ends without a transaction.

        Returns:
            The settings as stored, and how many records the dataset would have.

        Raises:
            NotFoundError, TaskSettingsConflictError, ValueError: As ``load``.
            TaskSettingsInvalidError: With every problem.
        """
        change = draft.dataset
        try:
            row, stored = await self.load(grant, draft.revision)
            kept = await kept_files(self._db, row.dataset_version_id, change.kept_sources)
        except DatasetVersionGoneError:
            raise TaskSettingsConflictError from None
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
        return stored, kept.record_count + change.new_record_count

    async def received(
        self, grant: AccessGrant, revision: str, form: TaskDatasetForm, locale: str
    ) -> DatasetChange:
        """Check everything that does not take reading a new file; ends without a transaction.

        What takes no look at the records comes first, then the confirmation, then the records
        that stay.

        Args:
            grant: The grant of the task-scoped request.
            revision: The ``revision`` of the request's header.
            form: The request.
            locale: The request's language, for the defaults of a new output type.

        Raises:
            NotFoundError, PermissionDeniedError, TaskNotDraftError, TaskSettingsConflictError:
                The task is not as the caller read it; the first reason that holds. So it is
                when its files were replaced while the ones that stay were looked at.
            TaskSettingsInvalidError: With every problem of the same step.
            TaskSettingsResetUnconfirmedError: The caller did not confirm the save.
        """
        try:
            return await self._received(grant, revision, form, locale)
        except DatasetVersionGoneError:
            try:
                await self._writer.explain(grant, _task_id(grant))
            finally:
                await self._db.rollback()

    async def _received(
        self, grant: AccessGrant, revision: str, form: TaskDatasetForm, locale: str
    ) -> DatasetChange:
        fields, sources = form.fields, form.fields.dataset.kept_sources
        try:
            row, stored = await self._load_again(grant, revision)
            kept = await kept_files(self._db, row.dataset_version_id, sources)
            columns: tuple[str, ...] = ()
            if kept.version_id is not None and kept.columns is not None:
                columns = await usable_columns(self._db, kept.version_id, kept.ordinals)
        finally:
            await self._db.rollback()
        known = None if kept.columns is None else columns
        problems = self._check(
            fields, stored, kept, sources, len(form.dataset_files), path=_PAYLOAD, columns=known
        )
        problems += self._check_files(form, kept)
        if problems:
            raise invalid_settings(problems)
        config = self._composed(fields, stored, kept, locale)
        if not fields.acknowledge_resets:
            raise TaskSettingsResetUnconfirmedError
        used = used_columns(fields.field_roles, fields.list_title, fields.thread_fields, _PAYLOAD)
        needs = column_needs(used)
        scan = kept_scan(
            stored,
            used,
            fields.thread_fields,
            files_go=len(kept.ordinals) < kept.source_count,
            is_whole=not form.dataset_files,
        )
        async with self._scans if scan.reads_values(needs) else nullcontext():
            checked = await check_kept(self._db, kept, needs, scan)
            await self._db.rollback()
        if checked.problems:
            raise invalid_settings(dataset_problems(checked.problems))
        return DatasetChange(row, stored, checked.kept, columns, config, needs)

    def _check_files(self, form: TaskDatasetForm, kept: KeptFiles) -> list[CreateProblem]:
        """Return what is wrong with the declarations and sizes of the new files."""
        declared = form.fields.dataset.files
        if not declared and not form.dataset_files and not form.review_evidence:
            # A dataset without any file is refused as that and not as one that is too small.
            totals = check_totals(kept, 0, 0, 0) if kept.ordinals else []
            return dataset_problems(totals)
        problems = check_dataset_parts(len(declared), form.dataset_files, form.review_evidence)
        if any(problem.code == "incomplete_dataset" for problem in problems):
            return problems
        plan = ImportPlan(tuple(form.fields.row_source), file_plans(declared), kept=kept)
        found = self._imports.check(
            uploads(form.dataset_files), uploads(form.review_evidence), plan
        )
        return problems + dataset_problems(found)

    async def load(
        self, grant: AccessGrant, revision: str
    ) -> tuple[TaskSettingsRow, StoredSettings]:
        """Read the open task and refuse a ``revision`` that is not its current one.

        Raises:
            NotFoundError: The task does not exist or was archived.
            TaskSettingsConflictError: ``revision`` is another one, or malformed.
            ValueError: The grant is not task-scoped.
        """
        row = await self._tasks.find_settings(_task_id(grant))
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError
        return row, stored_settings_of(row)

    async def _load_again(
        self, grant: AccessGrant, revision: str
    ) -> tuple[TaskSettingsRow, StoredSettings]:
        """Read the task once the files are here; say what happened when it changed meanwhile.

        A publication and a change of the members move the ``revision`` too, and then that is
        the answer and not that another section was saved.
        """
        try:
            return await self.load(grant, revision)
        except TaskSettingsConflictError:
            await self._writer.explain(grant, _task_id(grant))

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
            selection_of(fields),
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
        selection = selection_of(fields)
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
        problems = check_composed_config(config, selection, stored, self._rules)
        if problems:
            raise invalid_settings(problems)
        return config
