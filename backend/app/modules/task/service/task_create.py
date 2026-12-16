"""Creating a task in one transaction, with replays (spec 03-02 §建立任務).

The transaction follows system-design §交易邊界與 session.
``TaskCreateService.create`` reads the account's replay record of the ``Idempotency-Key``
first: within the replay window the same content returns the first task and other
content is a conflict, whatever it holds. A new creation is checked, its attachments are
staged and published in the upload storage, and the five rows are written and committed
together; the attachments are retained only after the commit. Any failure before or
during the commit undoes the database and this batch of files together. When the
connection is lost during the commit the result is unknown, so only the database is
rolled back and the files are kept, as a reference to them may exist (the
``UploadBatch`` contract); a replay then finds the task if it was written.

Two sends of one creation that both find no record race to the unique key of
``(user_id, idempotency_key)``: the loser's write fails, it undoes its own batch and reads
the winner's record. No audit event is written (system-design decision 7).
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated

from anyio import to_thread
from fastapi import Depends, Request
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.schemas import ErrorDetail
from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)
from app.modules.task.creation_options import CREATE_REPLAY_WINDOW, TASK_CREATION_OPTIONS
from app.modules.task.errors import TaskCreateConflictError, TaskCreateInvalidError
from app.modules.task.guideline_attachments import (
    GUIDELINE_ATTACHMENT_POLICY,
    guideline_scope,
    upload_problem_code,
)
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMembership,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.schemas import ATTACHMENT_GROUPS, TaskCreateAttachment, TaskCreateFields
from app.modules.task.service.task_create_payload import (
    config_payload_of,
    content_digest,
    guideline_assets_of,
    request_digest,
)
from app.modules.task.task_create_rules import (
    CreateProblem,
    TaskCreateRules,
    check_task_create,
)

__all__ = ["TaskCreateOutcome", "TaskCreateService", "get_task_create_service"]

_MESSAGES: dict[str, str] = {
    "blank": "Must not be blank",
    "too_long": "Is longer than allowed",
    "unknown_option": "Is not one of the creation options",
    "duplicate": "Is chosen more than once",
    "output_outside_category": "Does not belong to a chosen category",
    "single_selection_exceeded": "Allows only one output type in a single-choice category",
    "input_count_mismatch": "The input columns do not match the input type",
    "not_a_column": "Is not a column of the dataset",
    "role_not_allowed": "An output column cannot be used here",
    "too_few_records": "The dataset has too few records",
    "out_of_range": "Must be at least 1 and less than datasetRecordCount",
    "too_many_attachments": "Has more attachments than allowed",
    "unsupported_format": "Attachments must be PDF, PNG, JPEG, WebP or Markdown",
    "too_large": "The attachment is larger than allowed",
}
_CONFIG_MESSAGE = "The task configuration does not pass the checks"


@dataclass(frozen=True)
class TaskCreateOutcome:
    """The result of a create request that succeeded.

    Attributes:
        task_id: The created task, or on a replay the task the first send created.
        replayed: Whether this was a replay that wrote nothing.
    """

    task_id: uuid.UUID
    replayed: bool


def _detail(problem: CreateProblem) -> ErrorDetail:
    return ErrorDetail(
        location="body",
        field=".".join(str(step) for step in problem.path),
        code=problem.code,
        message=_MESSAGES.get(problem.code, _CONFIG_MESSAGE),
    )


def _invalid(problems: Sequence[CreateProblem]) -> TaskCreateInvalidError:
    return TaskCreateInvalidError(errors=[_detail(problem) for problem in problems])


def _outcome_unknown(exc: BaseException) -> bool:
    """Whether a failed commit may still have been applied by the database.

    Only a connection lost during the commit (or the operation being cancelled
    mid-commit) leaves the result unknown; any other error, a write conflict, a
    refused constraint or a statement timeout on a live connection, certainly did not
    commit.
    """
    if isinstance(exc, DBAPIError):
        return exc.connection_invalidated
    return not isinstance(exc, Exception)


def _discard(batch: UploadBatch) -> None:
    try:
        batch.rollback()
    except UploadStorageError:
        batch.rollback()


@dataclass(frozen=True)
class _Ids:
    task: uuid.UUID
    config: uuid.UUID
    guideline: uuid.UUID


class TaskCreateService:
    """Creates draft tasks; owns the transaction of each creation.

    Args:
        db: The async session of the current request.
        storage: The private upload storage the attachments go to.
        rules: The creation options and declarations a new request is checked against.
        requests: The data access; a repository over ``db`` when omitted.
        replay_window: How long a creation's ``Idempotency-Key`` replays it.
        clock: Where the current time comes from; read once per creation.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        storage: UploadStorage,
        rules: TaskCreateRules,
        requests: TaskCreationRepository | None = None,
        replay_window: timedelta = CREATE_REPLAY_WINDOW,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._storage = storage
        self._rules = rules
        self._requests = requests if requests is not None else TaskCreationRepository(db)
        self._replay_window = replay_window
        self._clock = clock

    async def create(
        self,
        principal: Principal,
        key: uuid.UUID,
        fields: TaskCreateFields,
        attachments: Sequence[TaskCreateAttachment],
    ) -> TaskCreateOutcome:
        """Create a draft task led by the caller, or replay the creation ``key`` made.

        The caller was authorized for this request, replays included. Side effects on a
        new creation: five rows committed (task, configuration and guideline version 1,
        the caller's active project-leader membership, the replay record) and the
        attachments kept in the upload storage under the task's guideline scope.

        Args:
            principal: The caller; becomes the creator and project leader.
            key: The ``Idempotency-Key`` shared by every send of one creation.
            fields: The validated ``payload``.
            attachments: Both groups' attachments, each stream at position 0.

        Returns:
            The new task with ``replayed=False``, or the first send's task with
            ``replayed=True`` when the same content comes again within the window.

        Raises:
            TaskCreateConflictError: The window holds a creation with this key and other
                content; nothing is written.
            TaskCreateInvalidError: A new request breaks a rule or an attachment's content
                does not match its type; nothing is written.
            UploadStorageError: An attachment could not be stored; nothing is kept.
            sqlalchemy.exc.SQLAlchemyError: Writing or committing failed; nothing is kept,
                except the files when the commit's result is unknown.
        """
        now = self._clock()
        digest = request_digest(fields, attachments)
        try:
            record = await self._requests.find_request(principal.user_id, key)
            replay = self._replay(record, digest, now)
            if replay is not None:
                await self._db.rollback()
                return replay
            problems = check_task_create(fields, attachments, self._rules)
            if problems:
                raise _invalid(problems)
        except BaseException:
            await self._db.rollback()
            raise
        expired = record.id if record is not None else None
        try:
            return await self._write(principal, key, digest, fields, attachments, now, expired)
        except IntegrityError as exc:
            if exc.connection_invalidated:
                raise
            replay = await self._after_lost_race(principal.user_id, key, digest, now)
            if replay is None:
                raise
            return replay

    def _replay(
        self, record: TaskCreationRequest | None, digest: str, now: datetime
    ) -> TaskCreateOutcome | None:
        if record is None or record.expires_at <= now:
            return None
        if record.request_digest != digest:
            raise TaskCreateConflictError
        return TaskCreateOutcome(task_id=record.task_id, replayed=True)

    async def _after_lost_race(
        self, user_id: uuid.UUID, key: uuid.UUID, digest: str, now: datetime
    ) -> TaskCreateOutcome | None:
        """Read the record another send committed meanwhile; ``None`` when there is none."""
        try:
            record = await self._requests.find_request(user_id, key)
            return self._replay(record, digest, now)
        finally:
            await self._db.rollback()

    async def _stage(
        self, batch: UploadBatch, attachments: Sequence[TaskCreateAttachment]
    ) -> dict[str, list[StoredUpload]]:
        """Stage every attachment; collect the content problems instead of stopping."""
        stored: dict[str, list[StoredUpload]] = {group: [] for group in ATTACHMENT_GROUPS}
        problems: list[CreateProblem] = []
        for file in attachments:
            try:
                saved = await to_thread.run_sync(
                    batch.stage, file.stream, file.filename, GUIDELINE_ATTACHMENT_POLICY
                )
            except UploadValidationError as error:
                problems.append(CreateProblem((file.group, file.index), upload_problem_code(error)))
                continue
            stored[file.group].append(saved)
        if problems:
            raise _invalid(problems)
        return stored

    async def _write(
        self,
        principal: Principal,
        key: uuid.UUID,
        digest: str,
        fields: TaskCreateFields,
        attachments: Sequence[TaskCreateAttachment],
        now: datetime,
        expired: uuid.UUID | None,
    ) -> TaskCreateOutcome:
        ids = _Ids(uuid.uuid4(), uuid.uuid4(), uuid.uuid4())
        batch: UploadBatch | None = None
        committing = False
        try:
            stored: dict[str, list[StoredUpload]] = {group: [] for group in ATTACHMENT_GROUPS}
            if attachments:
                batch = await to_thread.run_sync(self._storage.begin, guideline_scope(ids.task))
                stored = await self._stage(batch, attachments)
                await to_thread.run_sync(batch.publish)
            if expired is not None:
                await self._requests.delete_request(expired)
            await self._requests.add_task(
                *self._rows(principal, key, digest, fields, stored, now, ids)
            )
            committing = True
            await self._db.commit()
        except BaseException as exc:
            if committing and _outcome_unknown(exc):
                await self._db.rollback()
            else:
                await self._undo(batch)
            raise
        if batch is not None:
            await to_thread.run_sync(batch.retain)
        return TaskCreateOutcome(task_id=ids.task, replayed=False)

    async def _undo(self, batch: UploadBatch | None) -> None:
        try:
            await self._db.rollback()
        finally:
            if batch is not None:
                await to_thread.run_sync(_discard, batch)

    def _rows(
        self,
        principal: Principal,
        key: uuid.UUID,
        digest: str,
        fields: TaskCreateFields,
        stored: dict[str, list[StoredUpload]],
        now: datetime,
        ids: _Ids,
    ) -> tuple[Task, TaskConfigVersion, TaskGuidelineVersion, TaskMembership, TaskCreationRequest]:
        payload = config_payload_of(fields)
        guideline = {
            "annotator_guideline_text": fields.annotator_guideline_text,
            "annotator_guideline_assets": guideline_assets_of(stored["annotatorAttachments"]),
            "reviewer_guideline_text": fields.reviewer_guideline_text,
            "reviewer_guideline_assets": guideline_assets_of(stored["reviewerAttachments"]),
        }
        return (
            Task(
                id=ids.task,
                created_by_user_id=principal.user_id,
                current_config_version_id=ids.config,
                current_guideline_version_id=ids.guideline,
                sampling_value=fields.sampling_value,
                isolation_enabled=fields.isolation_enabled,
                force_guideline=fields.force_guideline,
                name=fields.name,
                status="draft",
                created_at=now,
                updated_at=now,
            ),
            TaskConfigVersion(
                id=ids.config,
                task_id=ids.task,
                version_no=1,
                config_payload=payload,
                content_digest=content_digest(payload),
                created_at=now,
            ),
            TaskGuidelineVersion(
                id=ids.guideline,
                task_id=ids.task,
                version_no=1,
                content_digest=content_digest(guideline),
                created_at=now,
                **guideline,
            ),
            TaskMembership(
                id=uuid.uuid4(),
                task_id=ids.task,
                user_id=principal.user_id,
                task_role="project_leader",
                membership_status="active",
                created_at=now,
                updated_at=now,
            ),
            TaskCreationRequest(
                id=uuid.uuid4(),
                user_id=principal.user_id,
                idempotency_key=key,
                request_digest=digest,
                task_id=ids.task,
                created_at=now,
                expires_at=now + self._replay_window,
            ),
        )


_SHIPPED_RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
"""The rules over the shipped configuration, built once when the module is imported."""


def get_task_create_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskCreateService:
    """FastAPI dependency: the service over the request's session and the upload storage.

    The rules come from the shipped creation options and declarations, which were checked
    against one another when loaded; the storage root is ``Settings.upload_storage_root``.
    """
    settings: Settings = request.app.state.settings
    return TaskCreateService(
        db,
        storage=UploadStorage(settings.upload_storage_root),
        rules=_SHIPPED_RULES,
    )
