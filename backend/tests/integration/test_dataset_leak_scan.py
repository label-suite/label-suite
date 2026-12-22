"""Nobody reads the protected half of a dataset from anywhere (dataset-import design D8; spec
dataset-protected-content; Hard Rule 6).

The scan starts from ``openapi.json``, not from a list someone keeps: ``tests/support/
leak_calls.py`` says how each operation is called, and how to add one. Every kind of person
calls each operation on a task that can be published and reads a task that cannot, because
its test data lacks answers. The files, their column names, review and document are full of
canaries (``tests/support/leak_scan.py``).

PostgreSQL's own log is checked by ``scripts/check-dataset-db-log.sh``.
"""

import io
import json
import logging
import os
import tempfile
import uuid
from collections.abc import AsyncIterator, Callable, Iterator, Sequence
from dataclasses import dataclass, field, replace
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.core.config import Settings
from app.core.permissions import TaskRole
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage
from app.modules.dataset import tasks as dataset_tasks
from app.modules.dataset.models import DatasetImportBatch
from app.modules.dataset.stored_files import SOURCE_NAMESPACE
from app.modules.task.models import Task
from tests.factories.accounts import add_user
from tests.factories.datasets import CANARIES, source_file, stored_items
from tests.integration.conftest import reset_audit_schema
from tests.support.browser import Browser
from tests.support.leak_calls import (
    CALLS,
    LEADER_DOES,
    Operation,
    Target,
    operations,
    unregistered,
)
from tests.support.leak_scan import (
    audit_text,
    forbidden_statement,
    found_in,
    marked_file,
    said,
    secrets_of,
    sent_statements,
    worker_messages,
)
from tests.support.publications import ReadyTask, add_team, published, send_publication
from tests.support.task_create import PDF, FilePart
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_members import add_invitation

pytestmark = pytest.mark.integration

DOCUMENT: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "openapi.json").read_text(encoding="utf-8")
)
ATTACHMENT: FilePart = ("annotatorAttachments", "guide.pdf", PDF)
UNUSED = [CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")]
ROLES = {"text": "input", **dict.fromkeys(UNUSED, "unused")}


@pytest.fixture
async def db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session on a database without accounts, tasks, datasets or audit records."""
    await reset_audit_schema(migrated_engine)
    try:
        async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
            yield session
    finally:
        await reset_audit_schema(migrated_engine)


@pytest.fixture
async def http(app: FastAPI, db: AsyncSession) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client that sees a server fault as the 500 a caller would get."""
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            yield client


@pytest.fixture
def spool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Give the process a temporary directory of its own."""
    directory = tmp_path / "spool"
    directory.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(directory))
    return directory


@dataclass
class Watch:
    """Everything the application wrote while a test ran, apart from its responses."""

    engine: Engine
    db: AsyncSession
    spool: Path
    log: io.StringIO
    records: pytest.LogCaptureFixture
    messages: list[str]

    async def leaks(self) -> list[str]:
        """Return what leaked, each with the place it leaked to."""
        secrets = await secrets_of(self.db)
        lines = [f"{record.getMessage()} {record.__dict__}" for record in self.records.records]
        places = {
            "log": self.log.getvalue() + "\n".join(lines),
            "audit": await audit_text(self.db),
            "worker": "\n".join(self.messages),
            "temporary directory": "\n".join(str(path) for path in self.spool.rglob("*")),
        }
        # Statements are logged with their column names, so the log is not read for hints.
        found = [
            f"{place}: {name}"
            for place, text in places.items()
            for name in found_in(text, secrets, hints=place in {"audit", "worker"})
        ]
        return found + [f"left behind: {path.name}" for path in self.spool.iterdir()]


@pytest.fixture
def watch(
    app: FastAPI,
    http: httpx.AsyncClient,
    db: AsyncSession,
    spool: Path,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Iterator[Watch]:
    """Watch the logs, the audit table, the worker's messages and the temporary directory."""
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)
    with worker_messages() as messages:
        yield Watch(app.state.engine.sync_engine, db, spool, log, caplog, messages)


@dataclass(frozen=True)
class Scene:
    """Two tasks with marked datasets, made by ``owner`` through the real endpoint."""

    owner: Browser
    ready: ReadyTask
    short: ReadyTask


async def _task(owner: Browser, db: AsyncSession, missing: Sequence[int] = ()) -> ReadyTask:
    """Create a task with its dataset, two annotators and a spare one, and a review roster."""
    created = await send_dataset(
        owner, [marked_file(5, missing)], fieldRoles=ROLES, attachments=[ATTACHMENT]
    )
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    team, roster = await add_team(db, task_id, annotators=3, reviewers=1, arbiters=1)
    return ReadyTask(task_id, owner, team, roster)


@pytest.fixture
async def scene(http: httpx.AsyncClient, db: AsyncSession) -> Scene:
    owner = await sign_in(http, db, "owner@example.com")
    return Scene(owner, await _task(owner, db), await _task(owner, db, missing=[2, 4]))


@dataclass(frozen=True)
class Person:
    """A kind of caller: the roles in both tasks and the system role."""

    roles: tuple[TaskRole, ...] = ()
    system: str = "user"

    @property
    def leads(self) -> bool:
        return "project_leader" in self.roles


PEOPLE = {
    "leader": Person(("project_leader",)),
    "leader who annotates": Person(("project_leader", "annotator")),
    "reviewer": Person(("reviewer",)),
    "annotator": Person(("annotator",)),
    "nobody": Person(),
    "super admin": Person(system="super_admin"),
}


@dataclass
class Scan:
    """Calls operations as one person and keeps what each response and query gave away.

    Attributes:
        leaks: What was given away, by operation.
        statuses: The lowest status each operation answered, so whether it ever succeeded.
    """

    caller: Browser
    secrets: dict[str, str]
    engine: Engine
    leaks: list[str] = field(default_factory=list)
    statuses: dict[str, int] = field(default_factory=dict)

    async def call(self, operation: Operation, target: Target, request: dict[str, Any]) -> str:
        """Send one request, check it, and return the response's body."""
        with sent_statements(self.engine) as sent:
            response = await self.caller.request(
                operation.method,
                operation.url(target),
                csrf=operation.method != "GET",
                **request,
            )
        best = self.statuses.get(operation.id, response.status_code)
        self.statuses[operation.id] = min(best, response.status_code)
        self._note(operation.id, response, sent)
        return response.text

    def _note(self, name: str, response: httpx.Response, sent: list[str]) -> None:
        refused = name == "createTaskPublication" and "missing_answer_total" in response.text
        self.leaks += [
            f"{name}: {secret}"
            for secret in found_in(said(response), self.secrets, hints=not refused)
        ]
        # Creating a task writes the protected half itself, and the refused publication is the
        # one request that may ask which answers are missing (spec 05-03 Q21).
        if name != "createTask" and not refused:
            self.leaks += [f"{name}: {each[:80]}" for each in sent if forbidden_statement(each)]


async def _target(db: AsyncSession, task: ReadyTask, caller_email: str) -> Target:
    owner_id = await user_id_of(db, "owner@example.com")
    pending = await add_invitation(
        db, task.id, f"{uuid.uuid4().hex}@example.com", "annotator", owner_id
    )
    spare = await add_user(db, email=f"{uuid.uuid4().hex}@example.com")
    return Target(
        db=db,
        owner=task.leader,
        task_id=task.id,
        caller_email=caller_email,
        roster=task.reviewers[0],
        member=task.annotators[2],
        invitation=pending.id,
        spare=spare.id,
    )


async def _call_everything(scan: Scan, ready: Target, short: Target) -> str:
    """Call every operation, the writes also with a body they refuse.

    Returns:
        The body answered to the publication of ``short``, whose test data lacks answers.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    ordered = [known[name] for name in CALLS]
    reads = [operation for operation in ordered if operation.method == "GET"]
    writes = [operation for operation in ordered if operation.method != "GET"]
    last = next(i for i, each in enumerate(writes) if each.id == "deleteTask")

    for target in (ready, short):
        for operation in reads:
            await scan.call(operation, target, await CALLS[operation.id](target))
    for operation in writes[:last]:
        request = await CALLS[operation.id](ready)
        await scan.call(operation, ready, request)
        if request:
            await scan.call(operation, ready, {"json": {"unexpected": "field"}})
    refused = await scan.call(
        known["createTaskPublication"], short, await CALLS["createTaskPublication"](short)
    )
    for operation in reads:
        await scan.call(operation, ready, await CALLS[operation.id](ready))
    # Only a draft can be deleted, and ``ready`` has published a round by now.
    await scan.call(known["deleteTask"], short, {})
    for operation in writes[last:]:
        await scan.call(operation, ready, await CALLS[operation.id](ready))
    return refused


# --- 每一個操作都要有呼叫方式 -----------------------------------------------------------


def test_every_operation_has_a_way_to_call_it() -> None:
    """Scenario: 新增的端點自動受檢."""
    assert unregistered(DOCUMENT, CALLS) == [], "register it in tests/support/leak_calls.py"
    assert set(CALLS) == {operation.id for operation in operations(DOCUMENT)}


@pytest.mark.parametrize("operation_id", sorted(CALLS))
def test_an_operation_without_one_is_named(operation_id: str) -> None:
    kept = {name: build for name, build in CALLS.items() if name != operation_id}

    assert unregistered(DOCUMENT, kept) == [operation_id]


# --- 抓得到洩漏 -------------------------------------------------------------------------


async def test_an_endpoint_that_gives_a_canary_away_is_named(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """The scan finds a leak: here the task's name is the marked answer."""
    leaked = update(Task).where(Task.id == scene.ready.id).values(name=CANARIES["answer"])
    await db.execute(leaked)
    await db.commit()
    scan = Scan(scene.owner, await secrets_of(db), watch.engine)
    target = await _target(db, scene.ready, "owner@example.com")

    for operation in operations(DOCUMENT):
        if operation.id in {"getTask", "getTaskOverview", "listTasks"}:
            await scan.call(operation, target, await CALLS[operation.id](target))

    assert scan.leaks == ["listTasks: answer", "getTask: answer"]


async def test_a_canary_outside_the_responses_is_named_with_its_place(watch: Watch) -> None:
    logging.getLogger("app.modules.task").error("sent %s", CANARIES["basis"])
    watch.messages.append(CANARIES["other"])
    (watch.spool / "kept.tmp").touch()

    assert await watch.leaks() == ["log: basis", "worker: other", "left behind: kept.tmp"]


def test_a_query_of_the_protected_half_is_found() -> None:
    allowed = (
        "SELECT dataset_import_batch.missing_answer_count > ? FROM dataset_import_batch",
        "SELECT dataset_import_batch.source_digest FROM dataset_import_batch",
    )
    refused = (
        "SELECT dataset_item_private.hidden_answer FROM dataset_item_private",
        "SELECT sum(dataset_import_batch.missing_answer_count) FROM dataset_import_batch",
        "SELECT dataset_import_batch.missing_answer_rows FROM dataset_import_batch",
        "SELECT dataset_import_batch.source_ref FROM dataset_import_batch",
        "SELECT dataset_import_batch.review_basis FROM dataset_import_batch",
        "SELECT dataset_version.digest_salt FROM dataset_version",
    )

    assert not any(forbidden_statement(each) for each in allowed)
    assert all(forbidden_statement(each) for each in refused)


# --- 六種人對每一個操作各呼叫一次 -------------------------------------------------------


@pytest.mark.parametrize("kind", PEOPLE)
async def test_nobody_reads_the_protected_half_from_any_endpoint(
    http: httpx.AsyncClient,
    db: AsyncSession,
    matrix_db: AsyncEngine,
    scene: Scene,
    watch: Watch,
    kind: str,
) -> None:
    """[05-03-S54] Scenario: 受保護的內容沒有角色讀得到."""
    person = PEOPLE[kind]
    email = "caller@example.com"
    roles = [Role(task.id, role) for task in (scene.ready, scene.short) for role in person.roles]
    caller = await sign_in(http, db, email, *roles, system_role=person.system)
    ready, short = [await _target(db, task, email) for task in (scene.ready, scene.short)]
    scan = Scan(caller, await secrets_of(db), watch.engine)

    refused = await _call_everything(scan, ready, short)

    assert scan.leaks == []
    assert await watch.leaks() == []
    assert set(scan.statuses) == set(CALLS)
    succeeded = {name for name in LEADER_DOES if scan.statuses[name] < 300}
    if person.leads:
        assert succeeded == LEADER_DOES
        items = [(error["field"], error["code"]) for error in json.loads(refused)["errors"]]
        assert items[:2] == [
            ("", "dataset_not_ready"),
            ("dataset.missingAnswerTotal.2", "missing_answer_total"),
        ]
        positions = [f"dataset.files.1.records.{row}" for row in (2, 4)]
        told = [] if "annotator" in person.roles else positions
        assert items[2:] == [(position, "missing_answer") for position in told]
    else:
        assert "getTaskDatasetLineage" not in succeeded
        assert not found_in(refused, {})


# --- 標記員到得了的地方 -----------------------------------------------------------------


def _shape(value: Any) -> Any:
    """Return the keys of a body at every depth, without its values."""
    if isinstance(value, dict):
        return {name: _shape(child) for name, child in value.items()}
    return [_shape(child) for child in value[:1]] if isinstance(value, list) else None


async def test_an_assigned_annotator_sees_what_a_task_without_a_dataset_shows(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """[05-03-S22] [05-03-S48] Scenarios: 標記員讀不到答案; 不得因部署方式降低保護 (the rounds on
    SQLite and PostgreSQL expect the same codes and keys)."""
    plain = await send_dataset(
        scene.owner, [source_file(b'[{"text":"a"},{"text":"b"}]', public=["text"])]
    )
    plain_id = uuid.UUID(plain.json()["data"]["taskId"])
    caller = await sign_in(http, db, "assigned@example.com", Role(scene.ready.id, "annotator"))
    other = await sign_in(http, db, "other@example.com", Role(plain_id, "annotator"))
    await published(scene.ready)
    secrets = await secrets_of(db)

    for path in ("/api/v1/tasks", "/api/v1/dashboard-entry-access"):
        seen, usual = [await each.request("GET", path) for each in (caller, other)]
        assert (seen.status_code, usual.status_code) == (200, 200)
        assert _shape(seen.json()["data"]) == _shape(usual.json()["data"])
        assert found_in(said(seen), secrets) == []
    for name in ("", "/task-overview", "/task-settings-detail", "/task-dataset-lineage"):
        refused = await caller.request("GET", f"/api/v1/tasks/{scene.ready.id}{name}")
        assert refused.status_code == 403
        assert found_in(said(refused), secrets) == []


async def test_the_public_half_holds_public_columns_only(db: AsyncSession, scene: Scene) -> None:
    """[05-03-S13] Scenario: 公開的部分不含四樣."""
    secrets = await secrets_of(db)
    version = await db.scalar(select(Task.dataset_version_id).where(Task.id == scene.ready.id))
    assert version is not None

    items = await stored_items(db, version)

    assert [item.public for item in items] == [{"text": f"public text {n}"} for n in range(1, 6)]
    assert all(CANARIES["answer"] in str(item.answer) for item in items)
    assert found_in(str([item.public for item in items]), secrets) == []


async def test_a_stored_file_cannot_be_downloaded(db: AsyncSession, scene: Scene) -> None:
    """[05-03-S27] Scenario: 匯入後預覽不得再讀受限來源."""
    await db.commit()
    [batch, *_] = (await db.scalars(select(DatasetImportBatch))).all()
    assert batch.review_evidence is not None
    base = f"/api/v1/tasks/{scene.ready.id}/task-guideline-attachments/1/annotator"
    assert (await scene.owner.request("GET", f"{base}/0")).status_code == 200

    for reference in (batch.source_ref, str(batch.review_evidence["object_key"])):
        for tried in {reference, reference.rsplit("/", 1)[-1]}:
            response = await scene.owner.request("GET", f"{base}/{tried}")
            assert response.status_code == 404
            assert "CANARY" not in response.text


# --- 紀錄、稽核、背景工作與暫存目錄 -----------------------------------------------------


def _failing_write(engine: Engine) -> Callable[[], None]:
    """Make the write of the protected rows fail with their content in the error's text."""
    leaked = CANARIES["answer"]

    def fail(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("INSERT INTO dataset_item_private"):
            raise OperationalError(leaked, {}, Exception(leaked))

    event.listen(engine, "before_cursor_execute", fail)
    return lambda: event.remove(engine, "before_cursor_execute", fail)


def _leave_an_orphan(root: Path) -> None:
    """Store a marked file no batch refers to, and age every stored file by a day and an hour."""
    batch = UploadStorage(root).begin(UploadScope(SOURCE_NAMESPACE, uuid.uuid4().hex))
    anything = UploadPolicy(4096, {".json": "application/json"}, lambda _stream, _type: True)
    batch.stage(io.BytesIO(marked_file().content), marked_file().name, anything)
    batch.publish()
    moment = (utc_now() - timedelta(hours=25)).timestamp()
    namespace = root / SOURCE_NAMESPACE
    for path in (*sorted(namespace.rglob("*"), reverse=True), namespace):
        os.utime(path, (moment, moment))


async def test_no_record_of_any_outcome_holds_protected_content(
    app: FastAPI, scene: Scene, watch: Watch
) -> None:
    """[05-03-S23] [05-03-S55] [05-03-S57] Scenarios: 答案也不得留在標記員看不到的地方; 個資審查不寫
    進系統紀錄檔; 紀錄與副本不含受保護的內容與名稱; 清理的紀錄不含檔案資訊."""
    owner, settings = scene.owner, app.state.settings
    secrets = await secrets_of(watch.db)
    broken = replace(marked_file(), content=marked_file().content[:-3])
    refused = await send_dataset(owner, [broken], fieldRoles=ROLES)
    restore = _failing_write(watch.engine)
    failed = await send_dataset(owner, [marked_file()], fieldRoles=ROLES)
    restore()
    await published(scene.ready)
    blocked = await send_publication(owner, scene.short.id)
    _leave_an_orphan(settings.upload_storage_root)
    worker = create_celery_app(settings)
    try:
        worker.tasks[dataset_tasks.SWEEP_ORPHAN_DATASET_FILES].apply(throw=True)
    finally:
        worker.close()

    assert [r.status_code for r in (refused, failed, blocked)] == [400, 500, 400]
    assert found_in(said(refused) + said(failed), secrets) == []
    assert await watch.leaks() == []
    log = watch.log.getvalue()
    assert "runPublished" in log
    assert "datasetFileSweep seen=3 deleted=1 failed=0 complete=true" in log
    assert any("sweep_orphan_dataset_files" in message for message in watch.messages)
    assert "deidentified" not in log and "sensitive_fields_protected" not in log
