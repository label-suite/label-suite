"""Saving a task's settings (spec 03-03 §調整任務設定; design D4, D7).

The skeleton follows system-design §寫入的流程與全有或全無.

``TaskSettingsUpdateService`` runs after ``require_permission(task.detail.edit,
conditions=(TASK_DRAFT_ONLY,))`` has granted the request and the router has read the
bounded body. Every save follows one skeleton: read the open task and its current
configuration, compare the ``revision`` (``409 TASK_SETTINGS_CONFLICT``), check the
content (``400 TASK_SETTINGS_INVALID``), build the new ``config_payload``, write nothing
when nothing changed, and otherwise write the task in one conditional ``UPDATE`` and add a
configuration version when the configuration changed, then read the settings back in the
same transaction and commit last. When the conditional write matches
no row, a second read tells why (``explain_refusal``). The service owns the transaction: it
commits a write and rolls back on any failure, so a refused save writes nothing. Nothing is
audited (system-design §稽核). Time comes from the injected clock, read once per save.
"""

import uuid
from typing import Annotated, Any, NoReturn

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.agreement_targets import ThresholdReset
from app.modules.task.creation_options import TASK_CREATION_OPTIONS, TaskCreationOptions
from app.modules.task.errors import (
    TaskNotDraftError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
    TaskSettingsResetUnconfirmedError,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.repository import (
    TaskCurrentValues,
    TaskSettingsRepository,
    TaskSettingsRow,
)
from app.modules.task.schemas import (
    TaskAgreementThresholdResetData,
    TaskBasicInfoDraft,
    TaskBasicInfoImpactData,
    TaskBasicInfoUpdate,
    TaskLabelConfigUpdate,
    TaskSettingResetData,
    TaskSettingsDetailData,
)
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.settings import TaskSettingsService, stored_settings_of
from app.modules.task.service.task_create_payload import (
    build_config_payload,
    content_digest,
    thread_field_map_of,
)
from app.modules.task.task_create_rules import CreateProblem, TaskCreateRules
from app.modules.task.task_settings_resets import ResetPlan, SettingReset, plan_resets
from app.modules.task.task_settings_rules import (
    SettingsSelection,
    StoredSettings,
    check_basic_info,
    check_config,
    check_label_config,
    compose_config,
    config_file_name_of,
    order_outputs,
    updated_at_of,
)

__all__ = [
    "TaskSettingsUpdateService",
    "build_task_settings_update_service",
    "get_task_settings_update_service",
]

_DRAFT = frozenset({"draft"})
"""The statuses the settings saves accept."""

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
        field_order=stored.field_order,
        config_file_name=file_name,
    )


def _selection(draft: TaskBasicInfoDraft) -> SettingsSelection:
    return SettingsSelection(tuple(draft.categories), draft.input_type, tuple(draft.output_types))


def _reset_data(
    reset: SettingReset | ThresholdReset,
) -> TaskSettingResetData | TaskAgreementThresholdResetData:
    if isinstance(reset, SettingReset):
        return TaskSettingResetData(setting=reset.setting, current=reset.current, after=reset.after)
    return TaskAgreementThresholdResetData(
        setting="agreementThreshold",
        output_type=reset.output_type,
        current=reset.current,
        after=reset.after,
    )


class TaskSettingsUpdateService:
    """Saves the sections of a task's settings; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        rules: The creation options and declarations the content is checked against.
        options: The categories and their dry-run ratios.
        roles: Reads the caller's effective roles when a write matched no row.
        reader: Reads the settings back after a save; over the same ``catalog``.
        catalog: The registered metrics and default thresholds.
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
        tasks: TaskSettingsRepository | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._rules = rules
        self._options = options
        self._roles = roles
        self._reader = reader
        self._catalog = catalog
        self._tasks = tasks or TaskSettingsRepository(db)
        self._clock = clock

    async def impact(
        self, grant: AccessGrant, draft: TaskBasicInfoDraft, locale: str
    ) -> TaskBasicInfoImpactData:
        """Return what saving ``draft`` would reset, checking it as the save would.

        It reads, compares the revision and checks the content like ``update_basic_info``
        and computes the resets with the same ``plan_resets``, then rolls back: nothing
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
            _, stored = await self._load(grant, draft.revision)
            _, plan = self._planned(draft, stored, locale)
        finally:
            await self._db.rollback()
        return TaskBasicInfoImpactData(resets=[_reset_data(reset) for reset in plan.resets])

    async def update_basic_info(
        self, grant: AccessGrant, update: TaskBasicInfoUpdate, locale: str
    ) -> TaskSettingsDetailData:
        """Save the basic info section: name, choices, column roles, list title and thread.

        The whole configuration is composed for the new choice (``compose_config``) and
        checked again. When the choice resets other values (``plan_resets``) the save
        needs ``acknowledge_resets`` and writes the reset values with it. A name-only save
        writes the task without a new configuration version; a save that changes nothing
        writes nothing. No single task type is derived or stored.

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
            config, plan = self._planned(update, stored, locale)
            payload = build_config_payload(
                categories=update.categories,
                input_type=update.input_type,
                config=config,
                field_roles=update.field_roles,
                list_title=update.list_title,
                thread_field_map=thread_field_map_of(update.thread_fields),
                row_source=stored.row_source,
                dataset_record_count=stored.dataset_record_count,
                field_order=list(stored.field_roles),
                config_file_name=stored.config_file_name,
            )
            if plan.resets and not update.acknowledge_resets:
                raise TaskSettingsResetUnconfirmedError
            return await self._write(grant, row, update.name, payload, plan)
        except BaseException:
            await self._db.rollback()
            raise

    def _planned(
        self, draft: TaskBasicInfoDraft, stored: StoredSettings, locale: str
    ) -> tuple[dict[str, Any], ResetPlan]:
        """Check a basic-info request and return its composed configuration and resets.

        Raises:
            TaskSettingsInvalidError: The request or the composed configuration breaks a
                rule.
        """
        selection = _selection(draft)
        problems = check_basic_info(
            draft.name,
            selection,
            draft.field_roles,
            draft.list_title,
            draft.thread_fields,
            stored,
            self._rules,
        )
        if problems:
            raise _invalid(problems)
        config = compose_config(stored, selection, self._rules.config, locale)
        problems = check_config(config, selection, self._rules)
        if problems:
            raise _invalid(problems)
        return config, plan_resets(stored, selection, self._options, self._catalog)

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
                raise _invalid(problems)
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
        changed = payload != row.config_payload
        now = self._clock()
        values = TaskCurrentValues(
            name=name,
            config_version_id=uuid.uuid4() if changed else row.config_version_id,
            sampling_value=plan.sampling_value,
            reset_setting_keys=plan.reset_setting_keys,
            agreement_overrides=plan.agreement_overrides,
        )
        stored = TaskCurrentValues(
            name=row.name,
            config_version_id=row.config_version_id,
            sampling_value=row.sampling_value,
            reset_setting_keys=row.reset_setting_keys,
            agreement_overrides=row.agreement_overrides,
        )
        if values == stored:
            return await self._reader.detail(grant)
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
                version_id=values.config_version_id,
                payload=payload,
                digest=content_digest(payload),
                now=now,
            )
        data = await self._reader.detail(grant)
        await self._db.commit()
        return data

    async def _refusal(self, grant: AccessGrant, task_id: uuid.UUID) -> NoReturn:
        """Raise the error that explains why the conditional write changed no row."""
        await explain_refusal(
            self._db,
            self._roles,
            grant.principal,
            task_id,
            allowed=_DRAFT,
            refusal=TaskNotDraftError,
        )


def build_task_settings_update_service(
    db: AsyncSession,
    *,
    tasks: TaskSettingsRepository | None = None,
    reader: TaskSettingsService | None = None,
    catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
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
    """
    return TaskSettingsUpdateService(
        db,
        rules=_SHIPPED_RULES,
        options=TASK_CREATION_OPTIONS,
        roles=TaskRoleReader(),
        reader=reader or TaskSettingsService(db, catalog=catalog),
        catalog=catalog,
        tasks=tasks,
    )


def get_task_settings_update_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskSettingsUpdateService:
    """FastAPI dependency: a ``TaskSettingsUpdateService`` over the request's session."""
    return build_task_settings_update_service(db, catalog=catalog)
