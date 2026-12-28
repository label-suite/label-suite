"""``TaskCreateService``: writing, the transaction and replays, below HTTP (system-design
§交易邊界與 session; spec task-creation "建立時一次完成四件事並建出草稿", "建立中途失敗就整件事
回到原狀", "同一次建立的重送").

The service runs on a real async session of the migrated test database and a real
``UploadStorage`` under ``tmp_path``. A failing storage, repository or clock is a subclass
or a callable handed to the constructor; nothing in the production code is switched for a
test. "Nothing left" means no row in any of the five tables and no file in the storage.
"""

import asyncio
import hashlib
import io
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, BinaryIO

import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
)
from app.modules.dataset.service import DatasetImportService
from app.modules.dataset.stored_files import SOURCE_NAMESPACE
from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.errors import TaskCreateConflictError, TaskCreateInvalidError
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_POLICY, guideline_scope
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
from app.modules.task.schemas import (
    TaskCreateAttachment,
    TaskCreateDatasetFile,
    TaskCreateFields,
)
from app.modules.task.service import TaskCreateOutcome, TaskCreateService
from app.modules.task.task_create_rules import TaskCreateRules
from tests.factories.accounts import add_user
from tests.factories.datasets import DIGEST_KEY
from tests.support.task_create import (
    MARKDOWN,
    PDF,
    attachment,
    fitting_file,
    payload,
    row_counts,
    stored_files,
    with_dataset,
)

pytestmark = pytest.mark.integration

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
NOW = datetime(2026, 12, 16, 8, 0, tzinfo=UTC)


class CountingStorage(UploadStorage):
    """The real storage, counting stages and failing the ``fail_at``-th one."""

    def __init__(self, root: Path, fail_at: int | None = None) -> None:
        super().__init__(root)
        self.fail_at = fail_at
        self.staged = 0

    def begin(self, scope: UploadScope) -> UploadBatch:
        batch = super().begin(scope)
        stage = batch.stage

        def counted(content: BinaryIO, filename: str, policy: UploadPolicy) -> StoredUpload:
            self.staged += 1
            if self.staged == self.fail_at:
                raise UploadStorageError("stage_failed")
            return stage(content, filename, policy)

        batch.stage = counted  # type: ignore[method-assign]
        return batch


class BrokenRepository(TaskCreationRepository):
    """Raises inside ``add_task`` after the task row was flushed."""

    async def add_task(self, *rows: Any) -> None:
        await super().add_task(*rows)
        raise RuntimeError("writing the guideline version failed")


class StrayGuidelineRepository(TaskCreationRepository):
    """Points the task at a guideline version that does not exist, failing on commit."""

    async def add_task(self, task: Task, *rows: Any) -> None:
        task.current_guideline_version_id = uuid.uuid4()
        await super().add_task(task, *rows)


class CommitFails(TaskCreationRepository):
    """Fails the commit with a database error on a live connection (a statement timeout).

    The commit certainly did not happen, so its outcome is not unknown.
    """

    async def add_task(self, *rows: Any) -> None:
        await super().add_task(*rows)

        def refuse(_session: Any) -> None:
            raise OperationalError("COMMIT", {}, Exception("statement timeout"))

        event.listen(self._session.sync_session, "before_commit", refuse, once=True)


@pytest.fixture
def sessions(migrated_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(migrated_engine, expire_on_commit=False)


async def _principal(db: AsyncSession, email: str = "creator@example.com") -> Principal:
    user = await add_user(db, email=email)
    return Principal(user_id=user.id, session_id=uuid.uuid4(), role="user")


def _source(fields: TaskCreateFields) -> TaskCreateDatasetFile:
    """Return the source file that ``_fields`` declared, as the form hands it on."""
    content = fitting_file(fields.model_dump(mode="json", by_alias=True)).content
    digest = hashlib.sha256(content).hexdigest()
    return TaskCreateDatasetFile(0, "made-up.json", io.BytesIO(content), len(content), digest)


class Creation(TaskCreateService):
    """The service as the router calls it: with the source file of the payload."""

    async def create(self, *args: Any, **kwargs: Any) -> TaskCreateOutcome:
        return await super().create(*args, dataset_files=[_source(args[2])], **kwargs)


def _service(
    db: AsyncSession,
    storage: UploadStorage,
    *,
    requests: TaskCreationRepository | None = None,
    clock: Callable[[], datetime] = lambda: NOW,
) -> TaskCreateService:
    datasets = DatasetImportService(storage, DIGEST_KEY, GUIDELINE_ATTACHMENT_POLICY)
    return Creation(
        db, storage=storage, rules=RULES, requests=requests, datasets=datasets, clock=clock
    )


def _fields(**overrides: Any) -> TaskCreateFields:
    return TaskCreateFields.model_validate(with_dataset(payload(**overrides))[0])


def _two_groups() -> tuple[TaskCreateAttachment, ...]:
    return (
        attachment("annotatorAttachments", 0, "guide.pdf", PDF),
        attachment("annotatorAttachments", 1, "notes.md", MARKDOWN),
        attachment("reviewerAttachments", 0, "review.pdf", PDF + b"reviewer"),
    )


async def _assert_nothing_left(db: AsyncSession, root: Path) -> None:
    await db.rollback()
    assert set((await row_counts(db)).values()) == {0}
    assert stored_files(root) == []


async def test_a_creation_writes_five_rows_and_two_separate_guideline_groups(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """Scenario: 標記說明存進任務 (service half); 建立出來的任務是草稿."""
    principal = await _principal(account_db)
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    async with sessions() as db:
        outcome = await _service(db, storage).create(
            principal, key, _fields(reviewerGuidelineText="Grade strictly."), _two_groups()
        )

    assert outcome.replayed is False
    async with sessions() as db:
        task = await db.get_one(Task, outcome.task_id)
        assert (task.status, task.name, task.sampling_value) == ("draft", "Sentiment review", 12)
        assert (task.isolation_enabled, task.force_guideline) == (True, False)
        assert (task.created_by_user_id, task.created_at, task.updated_at) == (
            principal.user_id,
            NOW,
            NOW,
        )
        config = await db.get_one(TaskConfigVersion, task.current_config_version_id)
        assert (config.task_id, config.version_no, config.config_payload["outputs"]) == (
            task.id,
            1,
            ["single_label"],
        )
        guideline = await db.get_one(TaskGuidelineVersion, task.current_guideline_version_id)
        assert guideline.version_no == 1
        assert guideline.annotator_guideline_text.startswith("Read the whole sentence")
        assert guideline.reviewer_guideline_text == "Grade strictly."
        assert [a["filename"] for a in guideline.annotator_guideline_assets] == [
            "guide.pdf",
            "notes.md",
        ]
        assert [a["filename"] for a in guideline.reviewer_guideline_assets] == ["review.pdf"]
        members = (await db.scalars(select(TaskMembership))).all()
        assert [(m.task_id, m.user_id, m.task_role, m.membership_status) for m in members] == [
            (task.id, principal.user_id, "project_leader", "active")
        ]
        request = (await db.scalars(select(TaskCreationRequest))).one()
        assert (request.user_id, request.idempotency_key, request.task_id) == (
            principal.user_id,
            key,
            task.id,
        )
        assert request.expires_at == NOW + timedelta(hours=24)
    first = guideline.annotator_guideline_assets[0]
    with storage.open(guideline_scope(task.id), first["object_key"]) as stored:
        assert stored.read() == PDF
    assert first["byte_size"] == len(PDF)


async def test_both_groups_empty_still_make_guideline_version_one(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """Scenario: 第四步整步可以空著 (service half)."""
    principal = await _principal(account_db)
    async with sessions() as db:
        outcome = await _service(db, UploadStorage(tmp_path / "uploads")).create(
            principal, uuid.uuid4(), _fields(annotatorGuidelineText=""), ()
        )

    async with sessions() as db:
        task = await db.get_one(Task, outcome.task_id)
        guideline = await db.get_one(TaskGuidelineVersion, task.current_guideline_version_id)
    assert (guideline.version_no, guideline.annotator_guideline_text) == (1, "")
    assert guideline.annotator_guideline_assets == guideline.reviewer_guideline_assets == []
    [source] = stored_files(tmp_path / "uploads")
    assert SOURCE_NAMESPACE in source.parts


@pytest.mark.parametrize("fail_at", [1, 2, 3])
async def test_a_failing_stage_leaves_nothing(
    account_db: AsyncSession,
    sessions: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    fail_at: int,
) -> None:
    """[03-02-S206] (service half) the n-th attachment cannot be stored."""
    principal = await _principal(account_db)
    root = tmp_path / "uploads"
    async with sessions() as db:
        with pytest.raises(UploadStorageError):
            await _service(db, CountingStorage(root, fail_at)).create(
                principal, uuid.uuid4(), _fields(), _two_groups()
            )
        await _assert_nothing_left(db, root)


@pytest.mark.parametrize("repository", [BrokenRepository, StrayGuidelineRepository, CommitFails])
async def test_a_failing_write_or_commit_leaves_nothing(
    account_db: AsyncSession,
    sessions: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    repository: type[TaskCreationRepository],
) -> None:
    """[03-02-S206] (service half) ``add_task`` raises, a deferred key fails on commit, or
    the commit fails on a live connection."""
    principal = await _principal(account_db)
    root = tmp_path / "uploads"
    async with sessions() as db:
        with pytest.raises(Exception) as raised:
            await _service(db, UploadStorage(root), requests=repository(db)).create(
                principal, uuid.uuid4(), _fields(), _two_groups()
            )
        assert not isinstance(raised.value, TaskCreateConflictError | TaskCreateInvalidError)
        await _assert_nothing_left(db, root)


async def test_content_that_does_not_match_its_extension_is_invalid_and_leaves_nothing(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    principal = await _principal(account_db)
    root = tmp_path / "uploads"
    files = (
        attachment("annotatorAttachments", 0, "guide.pdf", PDF),
        attachment("reviewerAttachments", 0, "fake.pdf", b"not a pdf"),
    )
    async with sessions() as db:
        with pytest.raises(TaskCreateInvalidError) as raised:
            await _service(db, UploadStorage(root)).create(
                principal, uuid.uuid4(), _fields(), files
            )
        await _assert_nothing_left(db, root)

    assert [(e.location, e.field, e.code) for e in raised.value.errors or ()] == [
        ("body", "reviewerAttachments.0", "unsupported_format")
    ]


async def test_the_same_content_again_returns_the_first_task_without_writing(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """[03-02-S208] (service half)."""
    principal = await _principal(account_db)
    storage = CountingStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    async with sessions() as db:
        first = await _service(db, storage).create(principal, key, _fields(), _two_groups())
    staged = storage.staged
    async with sessions() as db:
        before = await row_counts(db)
    async with sessions() as db:
        again = await _service(db, storage).create(principal, key, _fields(), _two_groups())
        assert await row_counts(db) == before

    assert again == TaskCreateOutcome(
        task_id=first.task_id, replayed=True, dataset_record_count=100
    )
    assert storage.staged == staged


async def test_other_content_with_the_same_key_is_a_conflict(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """[03-02-S209] (service half); even content that would break a rule."""
    principal = await _principal(account_db)
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    async with sessions() as db:
        await _service(db, storage).create(principal, key, _fields(), ())
    for changed in (_fields(samplingValue=13), _fields(samplingValue=0)):
        async with sessions() as db:
            with pytest.raises(TaskCreateConflictError):
                await _service(db, storage).create(principal, key, changed, ())
            assert (await row_counts(db))["task"] == 1


async def test_after_the_replay_window_the_same_key_creates_a_new_task(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """[03-02-S202] (service half) 24 hours and 1 second later."""
    principal = await _principal(account_db)
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    later = NOW + timedelta(hours=24, seconds=1)
    async with sessions() as db:
        first = await _service(db, storage).create(principal, key, _fields(), ())
    async with sessions() as db:
        second = await _service(db, storage, clock=lambda: later).create(
            principal, key, _fields(), ()
        )

    assert second.replayed is False
    assert second.task_id != first.task_id
    async with sessions() as db:
        assert (await row_counts(db))["task"] == 2
        request = (await db.scalars(select(TaskCreationRequest))).one()
    assert (request.task_id, request.created_at) == (second.task_id, later)


async def test_exactly_at_the_end_of_the_window_is_no_longer_a_replay(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    principal = await _principal(account_db)
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    async with sessions() as db:
        first = await _service(db, storage).create(principal, key, _fields(), ())
    async with sessions() as db:
        just_before = await _service(
            db, storage, clock=lambda: NOW + timedelta(hours=24) - timedelta(microseconds=1)
        ).create(principal, key, _fields(), ())
    async with sessions() as db:
        at_end = await _service(db, storage, clock=lambda: NOW + timedelta(hours=24)).create(
            principal, key, _fields(), ()
        )

    assert just_before == TaskCreateOutcome(
        task_id=first.task_id, replayed=True, dataset_record_count=100
    )
    assert at_end.replayed is False


async def test_different_accounts_may_use_the_same_key(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """Scenario: 不同的人用同一個識別各自建立 (service half)."""
    first = await _principal(account_db, "a@example.com")
    second = await _principal(account_db, "b@example.com")
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    async with sessions() as db:
        one = await _service(db, storage).create(first, key, _fields(), ())
    async with sessions() as db:
        two = await _service(db, storage).create(second, key, _fields(samplingValue=13), ())

    assert not one.replayed and not two.replayed
    assert one.task_id != two.task_id


class GatedRepository(TaskCreationRepository):
    """Holds every ``find_request`` that finds nothing until both racers have looked."""

    def __init__(self, session: AsyncSession, gate: "Gate") -> None:
        super().__init__(session)
        self._gate = gate

    async def find_request(self, user_id: uuid.UUID, key: uuid.UUID) -> Any:
        found = await super().find_request(user_id, key)
        if found is None:
            await self._gate.wait()
        return found


class Gate:
    """Releases the waiters once ``parties`` have arrived; later arrivals pass at once."""

    def __init__(self, parties: int) -> None:
        self._parties = parties
        self._arrived = 0
        self._open = asyncio.Event()

    async def wait(self) -> None:
        self._arrived += 1
        if self._arrived >= self._parties:
            self._open.set()
        await asyncio.wait_for(self._open.wait(), timeout=10)


async def test_two_simultaneous_sends_of_one_creation_make_one_task(
    account_db: AsyncSession, sessions: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    """Scenario: 同時送出兩次同一次建立只建一個 (service half).

    Both requests read "no replay record" before either writes. On PostgreSQL the later
    insert waits for the first transaction and fails on the unique key; on SQLite the
    later writer waits for the lock within ``busy_timeout``. Either way it reads the
    first record and replays it.
    """
    principal = await _principal(account_db)
    storage = UploadStorage(tmp_path / "uploads")
    key = uuid.uuid4()
    gate = Gate(2)

    async def send() -> TaskCreateOutcome:
        async with sessions() as db:
            service = _service(db, storage, requests=GatedRepository(db, gate))
            return await service.create(principal, key, _fields(), _two_groups())

    outcomes: list[TaskCreateOutcome] = await asyncio.gather(send(), send())

    assert sorted(o.replayed for o in outcomes) == [False, True]
    assert outcomes[0].task_id == outcomes[1].task_id
    async with sessions() as db:
        assert (await row_counts(db))["task"] == 1
    async with sessions() as db:
        task = await db.get_one(Task, outcomes[0].task_id)
        guideline = await db.get_one(TaskGuidelineVersion, task.current_guideline_version_id)
    attached = guideline.annotator_guideline_assets + guideline.reviewer_guideline_assets
    # One set of attachments and one source file.
    assert len(stored_files(tmp_path / "uploads")) == len(attached) + 1
