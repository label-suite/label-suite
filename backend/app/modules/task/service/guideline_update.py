"""Saving a task's guideline and serving its attachments (spec 03-03 §標記說明; design D4).

``TaskGuidelineUpdateService.update`` runs after ``require_permission(task.detail.edit,
conditions=(TASK_GUIDELINE_WRITABLE,))`` has granted the request and the router has read
the multipart request. It follows the settings skeleton: read the open task, compare the
``revision`` (``409 TASK_SETTINGS_CONFLICT``), refuse a new ``forceGuideline`` outside
draft (``409 TASK_NOT_DRAFT``), check the content (``400 TASK_SETTINGS_INVALID``, paths
and codes only, never a file name), stage the new attachments, and write nothing when
neither the content nor ``forceGuideline`` changed. Otherwise one conditional ``UPDATE``
points the task at the new version; a new version is added only when the two texts or two
attachment lists changed, keeping the untouched group as it was. The upload batch's life
wraps the transaction: published before the read-back and commit, retained after the
commit, rolled back on any failure before it; when the commit's result is unknown the
files are kept, as task creation does. Time comes from the injected clock, read once.

``attachment`` serves one attachment of one version, found by group and index only, never
by storage key, so no other task's file or scope can be reached.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Annotated, Any, BinaryIO, NoReturn

from anyio import to_thread
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import AppError, NotFoundError
from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadNotFoundError,
    UploadStorage,
    UploadValidationError,
)
from app.modules.task.errors import (
    TaskGuidelineLockedError,
    TaskNotDraftError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
)
from app.modules.task.guideline_attachments import (
    GUIDELINE_ATTACHMENT_POLICY,
    guideline_scope,
    upload_problem_code,
)
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.repository import (
    TaskRepository,
    TaskSectionRepository,
    TaskSettingsRepository,
    TaskSettingsRow,
)
from app.modules.task.schemas import (
    GuidelineGroup,
    TaskCreateAttachment,
    TaskGuidelineFields,
    TaskSettingsDetailData,
)
from app.modules.task.service.guideline_rules import (
    GUIDELINE_PARTS,
    check_guideline,
    group_assets,
    guideline_contents,
    new_guideline_contents,
)
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.settings import TaskSettingsService
from app.modules.task.service.task_create import commit_outcome_unknown, discard_batch
from app.modules.task.service.task_create_payload import content_digest
from app.modules.task.task_create_rules import CreateProblem
from app.modules.task.task_settings_rules import updated_at_of

__all__ = [
    "GUIDELINE_WRITABLE_STATUSES",
    "GuidelineAttachmentFile",
    "TaskGuidelineUpdateService",
    "build_task_guideline_update_service",
    "get_task_guideline_update_service",
]

GUIDELINE_WRITABLE_STATUSES = frozenset({"draft", "waiting_iaa_confirmation"})
"""The statuses a guideline save accepts; ``forceGuideline`` changes only in draft."""

_DRAFT = frozenset({"draft"})


class _LeftDraft(AppError):
    """Internal: the task left draft before a ``forceGuideline`` change was written."""

    status_code = 409
    code = "TASK_NOT_DRAFT"
    message_key = "task.not_draft"


@dataclass(frozen=True)
class GuidelineAttachmentFile:
    """One attachment opened for download.

    Attributes:
        stream: The open file; the caller closes it.
        file_name: The original file name.
        media_type: The stored media type.
        byte_size: Its size in bytes.
    """

    stream: BinaryIO
    file_name: str
    media_type: str
    byte_size: int


class TaskGuidelineUpdateService:
    """Saves a task's guideline and opens its attachments; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        storage: The private upload storage of the attachments.
        roles: Reads the caller's effective roles when a write matched no row.
        reader: Reads the settings back after a save.
        clock: The time of a save; read once per save.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        storage: UploadStorage,
        roles: TaskRoleReader,
        reader: TaskSettingsService,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._storage = storage
        self._roles = roles
        self._reader = reader
        self._tasks = TaskSettingsRepository(db)
        self._sections = TaskSectionRepository(db)
        self._clock = clock

    async def update(
        self,
        grant: AccessGrant,
        fields: TaskGuidelineFields,
        attachments: Sequence[TaskCreateAttachment],
    ) -> TaskSettingsDetailData:
        """Save the guideline section: both groups' text and attachments, and the policy.

        Args:
            grant: The ``task.detail.edit`` grant of the task-scoped request.
            fields: The validated ``payload``.
            attachments: The new attachments of both groups, each stream at position 0.

        Returns:
            The settings as stored after the save, with the new ``revision``.

        Raises:
            NotFoundError: The task does not exist or was archived, or the caller lost
                every effective role.
            PermissionDeniedError: The caller is no longer the task's project leader.
            TaskNotDraftError: ``forceGuideline`` changes and the task is not a draft.
            TaskGuidelineLockedError: The task left the editable statuses before the write.
            TaskSettingsConflictError: ``fields.revision`` is not the current one, or
                another save came first.
            TaskSettingsInvalidError: The content breaks a rule; nothing is stored.
            UploadStorageError: An attachment could not be stored; nothing is kept.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        batch: UploadBatch | None = None
        committing = False
        try:
            row = await self._load(grant, fields.revision)
            force_changed = fields.force_guideline != row.force_guideline
            if force_changed and row.status not in _DRAFT:
                raise TaskNotDraftError
            problems = check_guideline(fields, row.guideline, attachments)
            if problems:
                raise TaskSettingsInvalidError(errors=problem_details(problems))
            if attachments:
                batch = await to_thread.run_sync(self._storage.begin, guideline_scope(row.id))
            contents = new_guideline_contents(
                fields, row.guideline, await self._stage(batch, attachments)
            )
            changed = contents != guideline_contents(row.guideline)
            if not changed and not force_changed:
                data = await self._reader.detail(grant)
                await self._undo(batch)
                return data
            await self._write(grant, row, fields.force_guideline, contents if changed else None)
            data = await self._publish_and_read(grant, batch)
            committing = True
            await self._db.commit()
        except BaseException as exc:
            if committing and commit_outcome_unknown(exc):
                await self._db.rollback()
            else:
                await self._undo(batch)
            raise
        if batch is not None:
            await to_thread.run_sync(batch.retain)
        return data

    async def _publish_and_read(
        self, grant: AccessGrant, batch: UploadBatch | None
    ) -> TaskSettingsDetailData:
        """Publish the new files, then read the settings back inside the transaction."""
        if batch is not None:
            await to_thread.run_sync(batch.publish)
        return await self._reader.detail(grant)

    async def attachment(
        self, grant: AccessGrant, version_no: int, group: GuidelineGroup, index: int
    ) -> GuidelineAttachmentFile:
        """Open attachment ``index`` of ``group`` in guideline version ``version_no``.

        Args:
            grant: The ``task.detail.view`` grant of the task-scoped request.
            version_no: A version number of the task's guideline.
            group: ``annotator`` or ``reviewer``.
            index: The attachment's place in the group, from 0.

        Returns:
            The open file and how to describe it.

        Raises:
            NotFoundError: The task is gone or archived, or no such version or index.
            ValueError: The grant is not task-scoped.
            LookupError: The version names a file the storage does not hold; a server
                fault.
            UploadStorageError: The storage failed to open the file.
        """
        if grant.task_id is None:
            raise ValueError("the guideline attachments need a task-scoped grant")
        version = await self._sections.find_guideline(grant.task_id, version_no)
        if version is None:
            raise NotFoundError
        assets = group_assets(version, group)
        if not 0 <= index < len(assets):
            raise NotFoundError
        asset = assets[index]
        try:
            stream = await to_thread.run_sync(
                self._storage.open, guideline_scope(grant.task_id), str(asset["object_key"])
            )
        except UploadNotFoundError:
            raise LookupError("a guideline attachment is missing from the storage") from None
        return GuidelineAttachmentFile(
            stream=stream,
            file_name=str(asset["filename"]),
            media_type=str(asset["media_type"]),
            byte_size=int(asset["byte_size"]),
        )

    async def _load(self, grant: AccessGrant, revision: str) -> TaskSettingsRow:
        if grant.task_id is None:
            raise ValueError("the guideline needs a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError
        return row

    async def _stage(
        self, batch: UploadBatch | None, attachments: Sequence[TaskCreateAttachment]
    ) -> dict[str, list[StoredUpload]]:
        """Stage every new attachment; collect the content problems instead of stopping."""
        staged: dict[str, list[StoredUpload]] = {part: [] for part in GUIDELINE_PARTS}
        if batch is None:
            return staged
        problems: list[CreateProblem] = []
        for file in attachments:
            try:
                saved = await to_thread.run_sync(
                    batch.stage, file.stream, file.filename, GUIDELINE_ATTACHMENT_POLICY
                )
            except UploadValidationError as error:
                problems.append(CreateProblem((file.group, file.index), upload_problem_code(error)))
                continue
            staged[file.group].append(saved)
        if problems:
            raise TaskSettingsInvalidError(errors=problem_details(problems))
        return staged

    async def _write(
        self,
        grant: AccessGrant,
        row: TaskSettingsRow,
        force_guideline: bool,
        contents: dict[str, Any] | None,
    ) -> None:
        """Write the task and, when ``contents`` is given, the next guideline version."""
        now = self._clock()
        version_id = uuid.uuid4() if contents is not None else row.guideline.id
        allowed = _DRAFT if force_guideline != row.force_guideline else GUIDELINE_WRITABLE_STATUSES
        written = await self._sections.update_guideline(
            row.id,
            expected_updated_at=row.updated_at,
            leader_user_id=grant.principal.user_id,
            allowed=allowed,
            version_id=version_id,
            force_guideline=force_guideline,
            now=now,
        )
        if not written:
            await self._refuse(grant, row.id, policy_changed=allowed is _DRAFT)
        if contents is not None:
            await self._sections.add_guideline_version(
                row.id,
                version_id=version_id,
                contents=contents,
                digest=content_digest(contents),
                now=now,
            )

    async def _refuse(
        self, grant: AccessGrant, task_id: uuid.UUID, *, policy_changed: bool
    ) -> NoReturn:
        """Raise why the guideline write changed no row, under the condition it used.

        A ``forceGuideline`` change was written only for a draft: a task that has since
        moved to waiting for IAA confirmation is ``TaskNotDraftError``, one past it
        ``TaskGuidelineLockedError``. Any other save used the wider condition.
        """
        if not policy_changed:
            await explain_refusal(
                self._db,
                self._roles,
                grant.principal,
                task_id,
                allowed=GUIDELINE_WRITABLE_STATUSES,
                refusal=TaskGuidelineLockedError,
            )
        try:
            await explain_refusal(
                self._db,
                self._roles,
                grant.principal,
                task_id,
                allowed=_DRAFT,
                refusal=_LeftDraft,
            )
        except _LeftDraft:
            task = await TaskRepository(self._db).find_for_archive(task_id)
            if task is not None and task.status in GUIDELINE_WRITABLE_STATUSES:
                raise TaskNotDraftError from None
            raise TaskGuidelineLockedError from None

    async def _undo(self, batch: UploadBatch | None) -> None:
        try:
            await self._db.rollback()
        finally:
            if batch is not None:
                await to_thread.run_sync(discard_batch, batch)


def build_task_guideline_update_service(
    db: AsyncSession,
    *,
    storage: UploadStorage,
    reader: TaskSettingsService | None = None,
    catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
) -> TaskGuidelineUpdateService:
    """Return the service over ``db`` and ``storage``.

    Args:
        db: The request's session.
        storage: The upload storage.
        reader: A stand-in settings reader, for fault injection in tests; built over
            ``db`` when omitted.
        catalog: The registered metrics and default thresholds; the shipped ones when
            omitted.
    """
    return TaskGuidelineUpdateService(
        db,
        storage=storage,
        roles=TaskRoleReader(),
        reader=reader or TaskSettingsService(db, catalog=catalog),
    )


def get_task_guideline_update_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskGuidelineUpdateService:
    """FastAPI dependency: the service over the request's session and the upload storage."""
    settings: Settings = request.app.state.settings
    return build_task_guideline_update_service(
        db, storage=UploadStorage(settings.upload_storage_root), catalog=catalog
    )
