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
import tempfile
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, delete, event, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import create_celery_app
from app.core.config import Settings
from app.modules.dataset import tasks as dataset_tasks
from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.task.models import Task
from tests.factories.datasets import CANARIES, source_file, stored_items
from tests.integration.conftest import reset_audit_schema
from tests.integration.dataset_rows import version_row
from tests.support.annotation_list import set_task
from tests.support.dataset_change import Draft
from tests.support.leak_calls import CALLS, LEADER_DOES, operations
from tests.support.leak_scan import (
    FILE_NAME,
    Scan,
    Watch,
    found_in,
    marked_file,
    said,
    secrets_of,
    worker_messages,
)
from tests.support.leak_scene import (
    CONFIRMING,
    DOCUMENT,
    PAGES_OF_ANNOTATORS,
    PEOPLE,
    PREFILLED,
    REVIEWS,
    ROLES,
    WRITES_OF_ANNOTATORS,
    Scene,
    annotate,
    call_everything,
    leave_an_orphan,
    marked_task,
    owe,
    plain_task,
    read_guideline,
    read_pages,
    review,
    review_refused,
    shape_of,
    target_of,
    with_reviewer,
)
from tests.support.publications import published, send_publication
from tests.support.task_create_dataset import send_dataset
from tests.support.task_exports import app_files
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration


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


@pytest.fixture
async def scene(http: httpx.AsyncClient, db: AsyncSession) -> Scene:
    owner = await sign_in(http, db, "owner@example.com")
    return Scene(owner, await marked_task(owner, db), await marked_task(owner, db, missing=[2, 4]))


# --- 抓得到洩漏 -------------------------------------------------------------------------


async def test_an_endpoint_that_gives_a_canary_away_is_named(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """The scan finds a leak: here the task's name is the marked answer."""
    leaked = update(Task).where(Task.id == scene.ready.id).values(name=CANARIES["answer"])
    await db.execute(leaked)
    await db.commit()
    scan = Scan(scene.owner, db, watch.engine)
    target = await target_of(db, scene.ready, "owner@example.com")

    for operation in operations(DOCUMENT):
        if operation.id in {"getTask", "getTaskOverview", "listTasks"}:
            await scan.call(operation, target, await CALLS[operation.id](target))

    assert scan.leaks == ["listTasks: answer", "getTask: answer"]


async def test_a_secret_made_during_the_scan_is_named(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """The scan knows what the request itself made: here a header holds the new task's salt."""
    scan = Scan(scene.owner, db, watch.engine)
    target = await target_of(db, scene.ready, "owner@example.com")
    [operation] = [each for each in operations(DOCUMENT) if each.id == "createTask"]
    known = set((await secrets_of(db)).values())

    async def give_away(response: httpx.Response) -> None:
        [salt] = {
            batch.source_digest_salt for batch in await db.scalars(select(DatasetImportBatch))
        } - known
        response.headers["X-Trace"] = salt

    http.event_hooks["response"].append(give_away)
    await scan.call(operation, target, await CALLS["createTask"](target))

    assert scan.statuses == {"createTask": 201}
    [leak] = scan.leaks
    assert leak.startswith("createTask: source salt ")


async def test_a_secret_deleted_by_the_request_itself_is_named(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """The very first request deletes a draft version and gives its salt away in its answer."""
    sealed = await db.scalar(select(DatasetVersion).limit(1))
    assert sealed is not None
    row = version_row(sealed.dataset_id, sealed.imported_by_user_id, version_no=2)
    draft = DatasetVersion(**row | {"digest_salt": "5a17" * 16})
    db.add(draft)
    await db.commit()
    scan = Scan(scene.owner, db, watch.engine)
    target = await target_of(db, scene.ready, "owner@example.com")
    [operation] = [each for each in operations(DOCUMENT) if each.id == "getTask"]

    async def delete_and_give_away(response: httpx.Response) -> None:
        await db.execute(delete(DatasetVersion).where(DatasetVersion.id == draft.id))
        await db.commit()
        response.headers["X-Trace"] = "5a17" * 16

    http.event_hooks["response"].append(delete_and_give_away)
    await scan.call(operation, target, {})

    assert f"version salt {draft.id}" not in await secrets_of(db)
    assert scan.leaks == [f"getTask: version salt {draft.id}"]


async def test_a_canary_outside_the_responses_is_named_with_its_place(watch: Watch) -> None:
    logging.getLogger("app.modules.task").error("sent %s", CANARIES["basis"])
    watch.messages.append(CANARIES["other"])
    (watch.spool / "kept.tmp").touch()

    assert await watch.leaks() == ["log: basis", "worker: other", "left behind: kept.tmp"]


@pytest.mark.parametrize(
    ("operation_id", "said_too_much", "leaks"),
    [
        ("getTask", FILE_NAME, ["file name", "SOURCE-NAME"]),
        ("getTaskLabelPreview", FILE_NAME, ["file name", "SOURCE-NAME"]),
        ("getTaskDataset", CANARIES["other"], ["other"]),
        ("getTaskDataset", CANARIES["answer_column"], ["answer_column"]),
        ("getTaskDataset", "source_name", ["source_name"]),
    ],
    ids=[
        "the-name-elsewhere",
        "the-name-in-the-preview",
        "a-value",
        "a-column",
        "a-word-that-hints",
    ],
)
async def test_the_file_name_excuses_nothing_else(
    http: httpx.AsyncClient,
    db: AsyncSession,
    scene: Scene,
    watch: Watch,
    operation_id: str,
    said_too_much: str,
    leaks: list[str],
) -> None:
    """The dataset read may tell the file's name and nothing more; no other read may."""
    [operation] = [each for each in operations(DOCUMENT) if each.id == operation_id]
    target = await target_of(db, scene.ready, "owner@example.com")
    clean = Scan(scene.owner, db, watch.engine)
    assert FILE_NAME in await clean.call(
        next(each for each in operations(DOCUMENT) if each.id == "getTaskDataset"), target, {}
    )
    assert clean.leaks == []

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = said_too_much

    http.event_hooks["response"].append(give_away)
    scan = Scan(scene.owner, db, watch.engine)
    await scan.call(operation, target, {})

    assert scan.leaks == [f"{operation_id}: {leak}" for leak in leaks]


# --- 六種人對每一個操作各呼叫一次 -------------------------------------------------------


@pytest.mark.parametrize("kind", PEOPLE)
async def test_nobody_reads_the_protected_half_from_any_endpoint(
    app: FastAPI,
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
    files = app_files(app)
    ready, short = [
        await target_of(db, task, email, files=files) for task in (scene.ready, scene.short)
    ]
    scan = Scan(caller, db, watch.engine)

    refused = await call_everything(scan, ready, short)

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


SIZE = 1_357_913
"""The size of a changed file: seven digits that no other number of an answer has."""


@pytest.mark.parametrize("kind", ["reviewer", "annotator"])
async def test_a_member_learns_nothing_of_a_changed_dataset(
    http: httpx.AsyncClient,
    db: AsyncSession,
    matrix_db: AsyncEngine,
    scene: Scene,
    watch: Watch,
    kind: str,
) -> None:
    """Scenario: 標記員與審核員拿不到受保護的資料 (what exists today; items are #1279 and
    ``test_review_isolation.py``, prefilled labels #778, the lists #1338, the results #1258)."""
    person, file = PEOPLE[kind], marked_file(5)
    larger = replace(file, content=file.content.ljust(SIZE))
    changed = await Draft(scene.owner, scene.ready.id).replace([1], [larger], fieldRoles=ROLES)
    assert changed.status_code == 200, changed.text
    email = "caller@example.com"
    roles = [Role(task.id, role) for task in (scene.ready, scene.short) for role in person.roles]
    caller = await sign_in(http, db, email, *roles)
    ready, short = [await target_of(db, task, email) for task in (scene.ready, scene.short)]
    scan = Scan(caller, db, watch.engine, secrets={"file size": str(SIZE)})

    detail = await caller.request("GET", f"/api/v1/tasks/{scene.ready.id}/task-settings-detail")
    await call_everything(scan, ready, short)

    assert scan.leaks == []
    assert await watch.leaks() == []
    if kind == "reviewer":
        data = detail.json()["data"]
        assert data["fieldRoles"] == {"text": "input"}
        assert data["fieldOrder"] == ["text"]
        assert found_in(said(detail), await secrets_of(db)) == []
    else:
        assert detail.status_code == 403


# --- 標記員到得了的地方 -----------------------------------------------------------------


async def test_an_assigned_annotator_sees_what_a_task_without_a_dataset_shows(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """[05-03-S48] Scenarios: 不得因部署方式降低保護 (the rounds on SQLite and PostgreSQL expect the
    same codes and keys); 標記員讀不到答案, for the rest of the platform."""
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
        assert shape_of(seen.json()["data"]) == shape_of(usual.json()["data"])
        assert found_in(said(seen), secrets) == []
    for name in ("", "/task-overview", "/task-settings-detail", "/task-dataset-lineage"):
        refused = await caller.request("GET", f"/api/v1/tasks/{scene.ready.id}{name}")
        assert refused.status_code == 403
        assert found_in(said(refused), secrets) == []


@pytest.mark.parametrize("talks", [False, True], ids=["a text", "a dialogue"])
async def test_an_assigned_annotator_reads_their_pages_like_any_other(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch, talks: bool
) -> None:
    """Scenario: 全部端點的掃描涵蓋這三個: the annotation list and the workspace of a task with a
    test set answer an assigned annotator, with the keys of a task without one. The answers of both
    start with a column of the dataset, and both take a draft and a submission (#1317, #1318)."""
    marked, shapes = await marked_task(scene.owner, db, talks=talks, prefilled=True), []
    for task in (marked, await plain_task(scene.owner, db, talks=talks)):
        email = f"{task.id.hex}@example.com"
        caller = await sign_in(http, db, email, Role(task.id, "annotator"))
        # Every item goes to all four annotators, so the caller has one.
        await set_task(db, task.id, min_annotators=4, force_guideline=True)
        await published(task)
        target = await target_of(db, task, email)
        scan = Scan(caller, db, watch.engine)
        told = await read_pages(scan, target)
        await read_guideline(scan, target, told)
        await annotate(scan, target, told)
        # Now the item has a reviewer, whom none of the pages may tell of.
        await read_pages(scan, target)
        assert scan.reviewers
        assert set(scan.statuses.values()) == {200}
        assert scan.leaks == []
        assert set(told) == PAGES_OF_ANNOTATORS | {*WRITES_OF_ANNOTATORS, CONFIRMING}
        for listed in ("listAnnotationItems", "listAnnotationWorkspaceItems"):
            assert told[listed]["total"] == len(told[listed]["items"]) == 1
        for counted in ("getAnnotationTask", "getAnnotationWorkspace"):
            assert told[counted]["itemCount"] == 1
        question = told["getAnnotationWorkspaceItem"]
        [field], [prefill] = question["fields"], question["prefills"]
        shown = field["turns"][0]["text"] if talks else field["text"]
        assert (shown != "", prefill["value"]["value"]) == (True, "positive")
        assert PREFILLED not in (whole := json.dumps(told)) and "CANARY" not in whole
        assert told["listAnnotationWorkspaceItems"]["items"][0]["summary"] == shown
        shapes.append(shape_of(told))

    assert shapes[0] == shapes[1]
    assert await watch.leaks() == []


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


async def test_no_record_of_any_outcome_holds_protected_content(
    app: FastAPI, scene: Scene, watch: Watch
) -> None:
    """[05-03-S23][05-03-S55][05-03-S57] Scenarios: 答案也不得留在標記員看不到的地方; 個資審查不寫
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
    leave_an_orphan(settings.upload_storage_root)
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


# --- 審核員到得了的地方 -----------------------------------------------------------------


@pytest.mark.parametrize("talks", [False, True], ids=["a text", "a dialogue"])
async def test_an_assigned_reviewer_reads_and_decides_like_any_other(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch, talks: bool
) -> None:
    """Scenario: 全部端點的掃描: somebody whose review it is reaches all five, with the keys
    of a task without a test set. Once he has the item to annotate himself, three are refused, and
    the refusals and their statements give nothing away either."""
    marked, shapes = await marked_task(scene.owner, db, talks=talks, prefilled=True), []
    for task in (marked, await plain_task(scene.owner, db, talks=talks)):
        annotator, email = f"a{task.id.hex}@example.com", f"r{task.id.hex}@example.com"
        writing = await sign_in(http, db, annotator, Role(task.id, "annotator"))
        reviewing = await sign_in(http, db, email, Role(task.id, "reviewer"))
        await set_task(db, task.id, min_annotators=4)
        await published(task)
        target = await target_of(db, task, annotator)
        by_annotator = Scan(writing, db, watch.engine)
        pages = await read_pages(by_annotator, target)
        await annotate(by_annotator, target, pages)
        target = await with_reviewer(db, await target_of(db, task, annotator), email)

        scan = Scan(reviewing, db, watch.engine)
        told = await review(scan, target)
        owing = Scan(reviewing, db, watch.engine)
        await owe(db, target, email)
        refused = await review_refused(owing, target)

        assert set(scan.statuses) == set(owing.statuses) == set(REVIEWS)
        assert set(scan.statuses.values()) == {200}
        assert (scan.leaks, owing.leaks) == ([], [])
        assert refused == {
            "getReviewWorkspace": 409,
            "listReviewWorkspaceUnits": 200,
            "getReviewWorkspaceUnit": 409,
            "updateReviewDraft": 409,
            "getReviewGuidelineFile": 200,
        }
        unit = told["getReviewWorkspaceUnit"]
        assert (unit["branch"], unit["unitId"]) == ("reviewable", str(target.unit))
        assert unit["fields"] == pages["getAnnotationWorkspaceItem"]["fields"]
        assert unit["draft"] is not None
        assert "CANARY" not in json.dumps(told)
        shapes.append(shape_of(told))
    assert await watch.leaks() == []

    assert shapes[0] == shapes[1]


async def test_a_reviewers_page_that_gives_something_away_is_named(
    http: httpx.AsyncClient, db: AsyncSession, scene: Scene, watch: Watch
) -> None:
    """The scan is worth something there as well: a protected value in an answer is found."""
    task = await marked_task(scene.owner, db, prefilled=True)
    writing = await sign_in(http, db, "a@example.com", Role(task.id, "annotator"))
    reviewing = await sign_in(http, db, "r@example.com", Role(task.id, "reviewer"))
    await set_task(db, task.id, min_annotators=4)
    await published(task)
    target = await target_of(db, task, "a@example.com")
    by_annotator = Scan(writing, db, watch.engine)
    await annotate(by_annotator, target, await read_pages(by_annotator, target))
    target = await with_reviewer(db, await target_of(db, task, "a@example.com"), "r@example.com")

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = CANARIES["answer"]

    http.event_hooks["response"].append(give_away)
    scan = Scan(reviewing, db, watch.engine)
    await review(scan, target)

    assert {leak.split(":")[0] for leak in scan.leaks} == set(REVIEWS)
