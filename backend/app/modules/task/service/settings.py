"""Reading a task's settings (spec 03-03 §調整任務設定; system-design §元件清單).

``TaskSettingsService.detail`` runs after ``require_permission(task.detail.view)`` has
granted the request. It reads the open task and its current configuration and guideline
versions once more, because the task may have been archived since the grant, the last
isolation change, the latest round, the counts of the review roster and the total of the bound
dataset, and names the
creator and the person who last changed isolation through ``account``'s public
``actor_names`` (ADR-003 D12): the current name, or the deletion code of a deleted account,
never an Email or account ID. The response lists its fields explicitly; attachments are
named by group and index, never by storage key. The service only reads and never commits; a
failed read is a server fault and is passed on.

Each output type's threshold in force comes from ``effective_targets`` over the output-type
catalog. A save answers with this service's read, so whoever builds one for a save passes
the catalog the request runs with.
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.core.audit import AuditEvent, summary_view
from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.agreement_targets import effective_targets, reset_key
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.repository import (
    GuidelineRow,
    ReviewRosterRepository,
    TaskSectionRepository,
    TaskSettingsRepository,
    TaskSettingsRow,
    TrialRoundRepository,
)
from app.modules.task.schemas import (
    ResetSetting,
    StoredFieldRole,
    TaskAgreementThresholdData,
    TaskCreatorData,
    TaskGuidelineAttachmentData,
    TaskGuidelineData,
    TaskGuidelineGroupData,
    TaskIsolationChangeData,
    TaskReviewSummaryData,
    TaskSamplingData,
    TaskSettingsDetailData,
    TaskThreadFields,
)
from app.modules.task.service.dataset_sources import (
    BoundDatasetSource,
    get_dataset_item_source,
    total_item_count,
)
from app.modules.task.task_settings_rules import StoredSettings, revision_of

__all__ = [
    "RESET_SETTING_NAMES",
    "TaskSettingsService",
    "get_task_settings_service",
    "guideline_group",
    "stored_settings_of",
]

RESET_SETTING_NAMES: Mapping[str, ResetSetting] = {"sampling_value": "samplingValue"}
"""Each stored reset key and the setting it names in the response."""


def _stored_roles(stored: StoredSettings) -> dict[str, StoredFieldRole]:
    """Return the stored columns whose role is a stored one; ``unused`` is never stored."""
    roles: dict[str, StoredFieldRole] = {}
    for name, role in stored.field_roles.items():
        if role != "unused":
            roles[name] = role
    return roles


def stored_settings_of(row: TaskSettingsRow) -> StoredSettings:
    """Return the rules' view of a settings row.

    A switch that cannot be turned off reads as on, whatever an old version holds; the row
    is not changed.
    """
    payload = dict(row.config_payload)
    if "output_configs" in payload:
        payload["output_configs"] = OUTPUT_SETTINGS_CATALOG.keep_always_on(
            payload["output_configs"]
        )
    return StoredSettings.from_payload(
        name=row.name,
        sampling_value=row.sampling_value,
        payload=payload,
        agreement_overrides=row.agreement_overrides,
        reset_setting_keys=row.reset_setting_keys,
    )


def _thread(stored: StoredSettings) -> TaskThreadFields | None:
    thread = stored.thread_field_map
    if thread is None:
        return None
    return TaskThreadFields.model_validate(
        {
            "column": thread.get("column"),
            "text": thread.get("text"),
            "speaker": thread.get("speaker"),
            "turnId": thread.get("turn_id"),
            "replyTo": thread.get("reply_to"),
        }
    )


def guideline_group(text: str, assets: Sequence[dict[str, Any]]) -> TaskGuidelineGroupData:
    """Return one guideline group as the response names it: text and indexed attachments."""
    return TaskGuidelineGroupData(
        text=text,
        attachments=[
            TaskGuidelineAttachmentData(
                index=index,
                file_name=asset["filename"],
                media_type=asset["media_type"],
                byte_size=asset["byte_size"],
            )
            for index, asset in enumerate(assets)
        ],
    )


def _guideline(row: TaskSettingsRow) -> TaskGuidelineData:
    version: GuidelineRow = row.guideline
    return TaskGuidelineData(
        version_no=version.version_no,
        force_guideline=row.force_guideline,
        annotator=guideline_group(version.annotator_text, version.annotator_assets),
        reviewer=guideline_group(version.reviewer_text, version.reviewer_assets),
    )


def _isolation_change(
    event: AuditEvent | None, names: Mapping[uuid.UUID, account_service.ActorName]
) -> TaskIsolationChangeData | None:
    if event is None or event.actor_user_id is None:
        return None
    change = summary_view(event).changes["isolation_enabled"]
    actor = names.get(event.actor_user_id)
    if actor is None:
        raise LookupError("the isolation change's actor cannot be read")
    return TaskIsolationChangeData(
        changed_at=event.occurred_at,
        changed_by=TaskCreatorData(name=actor.name, deleted_code=actor.deleted_code),
        before=bool(change.before.value),
        after=bool(change.after.value),
    )


class TaskSettingsService:
    """Answers a task's settings for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        tasks: Reads the task and its configuration; built over ``db`` when omitted.
        catalog: The registered metrics and default thresholds; the shipped ones when
            omitted.
        source: Where the task's dataset is read; the bound version when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        tasks: TaskSettingsRepository | None = None,
        catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
        source: DatasetItemSource | None = None,
    ) -> None:
        self._db = db
        self._catalog = catalog
        self._tasks = tasks or TaskSettingsRepository(db)
        self._sections = TaskSectionRepository(db)
        self._rosters = ReviewRosterRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._source = source or BoundDatasetSource()

    async def detail(self, grant: AccessGrant) -> TaskSettingsDetailData:
        """Return the granted task's basic info and label settings with their revision.

        Args:
            grant: A task-scoped grant (``task.detail.view`` or ``task.detail.edit``).

        Returns:
            The nineteen fields of the allowlist.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            LookupError: The creator's or the isolation changer's account cannot be read
                (their foreign keys forbid it); a server fault.
            Exception: Whatever reading the task or the creator raises, unchanged.
        """
        if grant.task_id is None:
            raise ValueError("the task settings need a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        change = await self._sections.last_isolation_change(row.id)
        people = {row.created_by_user_id}
        if change is not None and change.actor_user_id is not None:
            people.add(change.actor_user_id)
        names = await account_service.actor_names(self._db, people)
        creator = names.get(row.created_by_user_id)
        if creator is None:
            raise LookupError("the task's creator cannot be read")
        stored = stored_settings_of(row)
        selection = stored.selection
        return TaskSettingsDetailData(
            name=row.name,
            categories=list(selection.categories),
            input_type=selection.input_type,
            output_types=list(selection.output_types),
            field_roles=_stored_roles(stored),
            field_order=list(_stored_roles(stored)),
            list_title=stored.list_title,
            thread_fields=_thread(stored),
            config=stored.config(),
            config_file_name=stored.config_file_name,
            created_by=TaskCreatorData(name=creator.name, deleted_code=creator.deleted_code),
            created_at=row.created_at,
            updated_at=row.updated_at,
            revision=revision_of(row.updated_at),
            guideline=_guideline(row),
            sampling=TaskSamplingData(
                sampling_value=row.sampling_value,
                latest_round_item_count=await self._latest_item_count(row.id),
                min_annotators=row.min_annotators,
                isolation_enabled=row.isolation_enabled,
                isolation_last_change=_isolation_change(change, names),
                agreement_thresholds=self._thresholds(row, selection.output_types),
            ),
            review=await self._review(row.id),
            reset_settings=[
                RESET_SETTING_NAMES[key]
                for key in row.reset_setting_keys
                if key in RESET_SETTING_NAMES
            ],
            total_item_count=await total_item_count(self._db, self._source, row.id),
        )

    def _thresholds(
        self, row: TaskSettingsRow, output_types: Sequence[str]
    ) -> list[TaskAgreementThresholdData]:
        """Return the thresholds of every output type, in the task's order."""
        return [
            TaskAgreementThresholdData(
                output_type=target.output_type,
                target_threshold=target.override,
                effective_threshold=target.threshold,
                was_reset=reset_key(target.output_type) in row.reset_setting_keys,
            )
            for target in effective_targets(self._catalog, output_types, row.agreement_overrides)
        ]

    async def _latest_item_count(self, task_id: uuid.UUID) -> int | None:
        cycle = await self._rounds.current_cycle(task_id)
        if cycle is None or cycle.latest_round is None:
            return None
        return cycle.latest_round.item_count

    async def _review(self, task_id: uuid.UUID) -> TaskReviewSummaryData:
        counts = await self._rosters.counts(task_id)
        return TaskReviewSummaryData(reviewer_count=counts.reviewers, arbiter_count=counts.arbiters)


def get_task_settings_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    source: Annotated[DatasetItemSource, Depends(get_dataset_item_source)],
) -> TaskSettingsService:
    """FastAPI dependency: a ``TaskSettingsService`` over the request's session."""
    return TaskSettingsService(db, catalog=catalog, source=source)
