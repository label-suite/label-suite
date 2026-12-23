"""Creating a task in one transaction, with replays (spec 03-02 §建立任務).

The transaction follows system-design §交易邊界與 session. ``TaskCreateService.create`` reads the
account's replay record of the ``Idempotency-Key`` first: within the replay window the same
content returns the first task and other content is a conflict, whatever it holds. A new
creation is checked, its attachments are staged and published in the upload storage, and the
five rows are written and committed together; the attachments are retained only after the
commit. Any failure before or during the commit undoes the database and this batch of files
together. When the connection is lost during the commit the result is unknown, so only the
database is rolled back and the files are kept, as a reference to them may exist (the
``UploadBatch`` contract); a replay then finds the task if it was written.

Two sends of one creation that both find no record race to the unique key of
``(user_id, idempotency_key)``: the loser's write fails, it undoes its own batch and reads
the winner's record. Creating a task writes no audit event; sealing its dataset does.

With source files, ``create`` reads and checks them after the replay check, with no
transaction open, then writes, seals and binds the dataset in the task's own transaction.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Annotated

from anyio import to_thread
from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.auth import Principal
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import bulk_write, get_db
from app.core.upload_storage import (
    StoredUpload,
    UploadStorage,
)
from app.modules.dataset.service import (
    ColumnNeeds,
    DatasetImportRefusedError,
    DatasetImportService,
    DatasetProblem,
    FileClassification,
    FilePlan,
    FileReview,
    ImportContext,
    ImportPlan,
    NamedColumn,
    NestedFields,
    PreparedImport,
    StoredFiles,
    UploadedFile,
    sealed_version,
    version_item_count,
)
from app.modules.task.creation_options import CREATE_REPLAY_WINDOW, TASK_CREATION_OPTIONS
from app.modules.task.errors import TaskCreateConflictError, TaskCreateInvalidError
from app.modules.task.guideline_attachments import (
    guideline_scope,
)
from app.modules.task.models import TaskCreationRequest
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    TaskCreateAttachment,
    TaskCreateDatasetFile,
    TaskCreateFields,
)
from app.modules.task.service.problems import problem_details
from app.modules.task.service.task_create_files import (
    CreationFiles,
    RequestFiles,
    TaskCreateOutcome,
    commit_outcome_unknown,
    discard_batch,
    stage_attachments,
)
from app.modules.task.service.task_create_payload import request_content, request_digest
from app.modules.task.service.task_create_rows import NewTask, task_rows
from app.modules.task.task_create_rules import (
    CreateProblem,
    TaskCreateRules,
    check_task_create,
)
from app.modules.task.task_dataset_rules import (
    check_dataset_parts,
    is_dataset_sent,
    request_path,
    used_columns,
)

__all__ = [
    "TaskCreateOutcome",
    "TaskCreateService",
    "commit_outcome_unknown",
    "discard_batch",
    "get_task_create_service",
]


def _invalid(problems: Sequence[CreateProblem]) -> TaskCreateInvalidError:
    return TaskCreateInvalidError(errors=problem_details(problems))


def _uploads(files: Sequence[TaskCreateDatasetFile]) -> list[UploadedFile]:
    return [UploadedFile(f.filename, f.stream, f.byte_size, f.sha256) for f in files]


def _plan(fields: TaskCreateFields) -> ImportPlan:
    """Turn what the request declares into an import, without a word about the task's kind."""
    assert fields.dataset is not None  # noqa: S101 - check_dataset_parts has passed
    used = used_columns(fields)
    needs = ColumnNeeds(
        existing=tuple(NamedColumn(use.path, use.name) for use in used.columns),
        nested=None
        if used.thread is None
        else NestedFields(
            used.thread, tuple(NamedColumn(use.path, use.name) for use in used.thread_fields)
        ),
        public=used.public,
        filled=used.filled,
    )
    files = tuple(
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
        for file in fields.dataset.files
    )
    return ImportPlan(tuple(fields.row_source), files, needs)


def _dataset_problems(
    problems: Sequence[DatasetProblem], fields: TaskCreateFields, item_count: int | None = None
) -> list[CreateProblem]:
    """Return an import's problems at their places in the request, with the sample's."""
    found = [CreateProblem(request_path(problem.path), problem.code) for problem in problems]
    if item_count is not None and fields.sampling_value >= item_count:
        whole = sum(1 for problem in found if len(problem.path) == 1)
        found.insert(whole, CreateProblem(("payload", "samplingValue"), "out_of_range"))
    return found


class TaskCreateService:
    """Creates draft tasks; owns the transaction of each creation.

    Args:
        db: The async session of the current request.
        storage: The private upload storage the attachments go to.
        rules: The creation options and declarations a new request is checked against.
        requests: The data access; a repository over ``db`` when omitted.
        datasets: Takes in the dataset a request may hold; without it such a request fails.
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
        datasets: DatasetImportService | None = None,
        replay_window: timedelta = CREATE_REPLAY_WINDOW,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._storage = storage
        self._rules = rules
        self._requests = requests if requests is not None else TaskCreationRepository(db)
        self._datasets = datasets
        self._replay_window = replay_window
        self._clock = clock

    async def create(
        self,
        principal: Principal,
        key: uuid.UUID,
        fields: TaskCreateFields,
        attachments: Sequence[TaskCreateAttachment],
        *,
        dataset_files: Sequence[TaskCreateDatasetFile] = (),
        review_evidence: Sequence[TaskCreateDatasetFile] = (),
    ) -> TaskCreateOutcome:
        """Create a draft task led by the caller, or replay the creation ``key`` made.

        The caller was authorized for this request, replays included. Side effects on a
        new creation: five rows committed (task, configuration and guideline version 1,
        the caller's active project-leader membership, the replay record) and the
        attachments kept in the upload storage under the task's guideline scope. With a
        dataset, its rows, a sealed first version bound to the task, one audit record and
        its files are part of the same creation: all of it holds, or none.

        Args:
            principal: The caller; becomes the creator and project leader.
            key: The ``Idempotency-Key`` shared by every send of one creation.
            fields: The validated ``payload``.
            attachments: Both groups' attachments, each stream at position 0.
            dataset_files: The source files in source order.
            review_evidence: The supporting documents in the order sent.

        Returns:
            The new task with ``replayed=False``, or the first send's task with
            ``replayed=True`` when the same content comes again within the window.

        Raises:
            TaskCreateConflictError: This key made a task of other content within the window.
            TaskCreateInvalidError: A new request breaks a rule or a file cannot be used.
            UploadStorageError, sqlalchemy.exc.SQLAlchemyError: Storing, writing or committing
                failed; nothing is kept, except the files when the result is unknown.
        """
        now = self._clock()
        parts = RequestFiles(attachments, dataset_files, review_evidence)
        has_dataset = is_dataset_sent(fields, dataset_files, review_evidence)
        digest = self._digest(principal.user_id, key, fields, parts, has_dataset)
        try:
            record = await self._requests.find_request(principal.user_id, key)
            replaced = record.id if record is not None else None
            replay = await self._replay(record, digest, now)
        finally:
            # Releases the connection too: reading the source files can take a minute.
            await self._db.rollback()
        if replay is not None:
            return replay
        plan = self._check(fields, parts, has_dataset)
        prepared = await self._prepare(fields, parts, plan) if plan is not None else None
        count, order = (prepared.item_count, prepared.public_columns) if prepared else (None, None)
        new = NewTask(principal, key, digest, fields, count, order, now)
        try:
            return await self._write(new, parts, prepared, replaced)
        except IntegrityError as exc:
            if exc.connection_invalidated:
                raise
            replay = await self._after_lost_race(principal.user_id, key, digest, now)
            if replay is None:
                raise
            return replay
        finally:
            if prepared is not None:
                prepared.close()

    def _imports(self) -> DatasetImportService:
        if self._datasets is None:
            raise RuntimeError("dataset_import_service_missing")
        return self._datasets

    def _digest(
        self,
        user_id: uuid.UUID,
        key: uuid.UUID,
        fields: TaskCreateFields,
        parts: RequestFiles,
        has_dataset: bool,
    ) -> str:
        """Return the digest that recognises this request; keyed when it covers a dataset."""
        if not has_dataset:
            return request_digest(fields, parts.attachments)
        content = request_content(fields, parts.attachments, parts.sources, parts.evidence)
        return self._imports().request_digest(user_id, str(key), content)

    def _check(
        self, fields: TaskCreateFields, parts: RequestFiles, has_dataset: bool
    ) -> ImportPlan | None:
        """Check all that needs no file content; return the import to do, if any.

        Raises:
            TaskCreateInvalidError: With every problem found.
        """
        problems = check_task_create(
            fields, parts.attachments, self._rules, has_dataset=has_dataset
        )
        if not has_dataset:
            if problems:
                raise _invalid(problems)
            return None
        dataset = check_dataset_parts(fields, parts.sources, parts.evidence)
        plan = None
        if not any(problem.code == "incomplete_dataset" for problem in dataset):
            plan = _plan(fields)
            found = self._imports().check(_uploads(parts.sources), _uploads(parts.evidence), plan)
            dataset += _dataset_problems(found, fields)
        if problems or dataset:
            raise _invalid([*problems, *dataset])
        return plan

    async def _prepare(
        self, fields: TaskCreateFields, parts: RequestFiles, plan: ImportPlan
    ) -> PreparedImport:
        """Read and check the source files; the caller closes the result.

        Raises:
            TaskCreateInvalidError: A file cannot be used, or the sample is not below the
                platform's own count.
        """
        problems: list[CreateProblem] = []
        try:
            prepared = await self._imports().prepare(_uploads(parts.sources), plan)
        except DatasetImportRefusedError as error:
            problems = _dataset_problems(error.problems, fields, error.item_count)
        if problems:
            raise _invalid(problems)
        problems = _dataset_problems([], fields, prepared.item_count)
        if problems:
            prepared.close()
            raise _invalid(problems)
        return prepared

    async def _replay(
        self, record: TaskCreationRequest | None, digest: str, now: datetime
    ) -> TaskCreateOutcome | None:
        if record is None or record.expires_at <= now:
            return None
        if record.request_digest != digest:
            raise TaskCreateConflictError
        version_id = await self._requests.dataset_version_of(record.task_id)
        count = None if version_id is None else await version_item_count(self._db, version_id)
        return TaskCreateOutcome(record.task_id, replayed=True, dataset_record_count=count)

    async def _after_lost_race(
        self, user_id: uuid.UUID, key: uuid.UUID, digest: str, now: datetime
    ) -> TaskCreateOutcome | None:
        """Read the record another send committed meanwhile; ``None`` when there is none."""
        try:
            record = await self._requests.find_request(user_id, key)
            return await self._replay(record, digest, now)
        finally:
            await self._db.rollback()

    async def _store(
        self,
        new: NewTask,
        parts: RequestFiles,
        prepared: PreparedImport | None,
        files: CreationFiles[StoredFiles],
    ) -> tuple[dict[str, list[StoredUpload]], uuid.UUID]:
        """Put every file into the storage, noting each batch in ``files`` as soon as it is."""
        dataset_id = uuid.uuid4()
        problems: list[CreateProblem] = []
        stored: dict[str, list[StoredUpload]] = {group: [] for group in ATTACHMENT_GROUPS}
        if parts.attachments:
            batch = await to_thread.run_sync(self._storage.begin, guideline_scope(new.ids.task))
            files.attachments = batch
            stored, problems = await stage_attachments(batch, parts.attachments)
            if problems:
                raise _invalid(problems)
            await to_thread.run_sync(batch.publish)
        if prepared is not None:
            problems = []
            try:
                files.dataset = await self._imports().store(
                    prepared, _uploads(parts.evidence), dataset_id
                )
            except DatasetImportRefusedError as error:
                problems = _dataset_problems(error.problems, new.fields)
            if problems:
                raise _invalid(problems)
        return stored, dataset_id

    async def _write(
        self,
        new: NewTask,
        parts: RequestFiles,
        prepared: PreparedImport | None,
        replaced: uuid.UUID | None,
    ) -> TaskCreateOutcome:
        files = CreationFiles[StoredFiles]()
        committing = False
        try:
            stored, dataset_id = await self._store(new, parts, prepared, files)
            async with bulk_write(self._db):
                if replaced is not None:
                    await self._requests.delete_request(replaced)
                # Before the dataset: a second send loses here and not after writing every item.
                await self._requests.add_task(*task_rows(new, stored, self._replay_window))
                if prepared is not None and files.dataset is not None:
                    await self._bind_dataset(new, prepared, files.dataset, dataset_id)
            committing = True
            await self._db.commit()
        except BaseException as exc:
            if committing and commit_outcome_unknown(exc):
                await self._db.rollback()
            else:
                await self._undo(files)
            raise
        await to_thread.run_sync(files.retain)
        return TaskCreateOutcome(
            new.ids.task, replayed=False, dataset_record_count=new.record_count
        )

    async def _bind_dataset(
        self,
        new: NewTask,
        prepared: PreparedImport,
        stored: StoredFiles,
        dataset_id: uuid.UUID,
    ) -> None:
        """Write and seal the dataset, then bind the sealed version to the task."""
        actor = AuditActor.user(new.principal.user_id, new.principal.role)
        context = ImportContext(new.principal.user_id, actor, new.ids.task, new.now)
        version = await self._imports().write(self._db, prepared, stored, dataset_id, context)
        condition = sealed_version(version.version_id)
        if not await self._requests.bind_dataset(new.ids.task, version.version_id, condition):
            raise RuntimeError("dataset_version_not_sealed")

    async def _undo(self, files: CreationFiles[StoredFiles]) -> None:
        try:
            await self._db.rollback()
        finally:
            await to_thread.run_sync(files.discard)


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
        datasets=request.app.state.dataset_import_service,
    )
