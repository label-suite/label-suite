"""Nothing of an export gets out except the file, to those who may have it (8.1; design D17).

The conditions, the content and the producer's own error carry a marker each, and so do the names
and addresses of the people. One journey goes through every way an export can end; what was
answered, logged and recorded on the way is then searched.
"""

import io
import json
import logging
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor, AuditEvent
from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.core.config import Settings
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import TaskExportService, TaskExportStoreError
from app.modules.task.tasks import CLEAN_UP_TASK_EXPORTS_TASK
from tests.conftest import make_test_settings
from tests.support.browser import Browser
from tests.support.export_states import every_state
from tests.support.failing_writes import no_audit_records
from tests.support.leak_scan import said
from tests.support.profile import set_user
from tests.support.task_exports import (
    BODY,
    NAME,
    ExportTask,
    add_export,
    add_leader,
    app_files,
    content_of,
    export_path,
    export_task,
    exports,
    fetch,
    grant_of,
    make_safe,
    make_unsafe,
    record,
    request_of,
    signed_in,
    stored,
)

pytestmark = pytest.mark.integration

CONDITIONS = {"note": "CANARY-conditions"}
MARKERS = ("CANARY-conditions", "CANARY-content", "CANARY-theirs")


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    found = await export_task(audit_db)
    await set_user(audit_db, found.leader, name="CANARY-name-leader")
    await set_user(audit_db, found.other, name="CANARY-name-other")
    return found


@pytest.fixture
def logged(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Callable[[], str]:
    """Return everything the application logged: the lines, and the records with their fields."""
    buffer = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)

    def everything() -> str:
        records = [f"{each.getMessage()} {each.__dict__}" for each in caplog.records]
        return buffer.getvalue() + "\n".join(records)

    return everything


async def _places(db: AsyncSession, files: ExportFileStore) -> dict[str, str]:
    """Return what tells where a file is or what it holds, of every export."""
    found = {"root": str(files.root)}
    for number, export_id in enumerate(await exports(db)):
        row = await record(db, export_id)
        for column in ("artifact_ref", "artifact_sha256", "request_digest"):
            if row[column] is not None:
                found[f"{column} {number}"] = row[column]
    return found


def _people(task: ExportTask) -> dict[str, str]:
    return {
        "leader's name": "CANARY-name-leader",
        "other's name": "CANARY-name-other",
        "leader's address": "leader-one@example.com",
        "other's address": "other-one@example.com",
        "leader": str(task.leader),
        "leader, short": task.leader.hex,
        "other": str(task.other),
        "other, short": task.other.hex,
    }


def _found(text: str, secrets: dict[str, str]) -> list[str]:
    return [name for name, secret in secrets.items() if secret in text]


async def test_an_annotator_gets_nothing_of_an_export(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    logged: Callable[[], str],
) -> None:
    """Scenario: 標記員取不到匯出內容."""
    states = await every_state(audit_db, task, files)
    await add_leader(audit_db, task.task_id, "annotator@example.com", role="annotator")
    browser = await signed_in(audit_client, "annotator@example.com")
    secrets = await _places(audit_db, files) | {name: name for name in (*MARKERS, NAME)}

    answers = [await fetch(browser, task, export_id) for export_id in states.values()]

    assert {answer.status_code for answer in answers} == {403}
    assert _found("\n".join(said(answer) for answer in answers), secrets | _people(task)) == []
    assert _found(logged(), secrets) == []


@dataclass(frozen=True)
class Journey:
    """What was answered on the way, and what must not be found."""

    delivered: httpx.Response
    refused: list[httpx.Response]
    places: dict[str, str]
    audited: str


async def _ended(
    db: AsyncSession, engine: AsyncEngine, task: ExportTask, files: ExportFileStore
) -> uuid.UUID:
    """Store one export, and let others fail in every way there is; return the first."""
    service = TaskExportService(db, files)

    async def begun() -> uuid.UUID:
        request = request_of(task, conditions_snapshot=CONDITIONS)
        return (await service.begin(grant_of(task), request)).export_id

    def broken() -> Iterator[bytes]:
        yield BODY
        raise LookupError("CANARY-theirs")

    ready, theirs, faulty, unrecorded, reported = [await begun() for _ in range(5)]
    await service.store(ready, content_of(), task.actor)
    with pytest.raises(LookupError):
        await service.store(theirs, content_of(chunks=broken()), task.actor)
    make_unsafe(files.root)
    with pytest.raises(TaskExportStoreError):
        await service.store(faulty, content_of(), task.actor)
    make_safe(files.root)
    async with no_audit_records(engine):
        with pytest.raises(TaskExportStoreError):
            await service.store(unrecorded, content_of(), task.actor)
    await service.fail(reported, "source_unreadable")
    await service.stop_source_deleted(
        task.task_id, await add_export(db, task, files), AuditActor.system()
    )
    return ready


async def _audit_text(db: AsyncSession) -> str:
    """Return every audit record of an export but for its actor, whose place is there."""
    rows = await db.scalars(select(AuditEvent).where(AuditEvent.target_type == "task_export"))
    columns = [each.name for each in AuditEvent.__table__.c if each.name != "actor_user_id"]
    text = json.dumps([{name: str(getattr(row, name)) for name in columns} for row in rows])
    await db.rollback()
    return text


@pytest.fixture
async def journey(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    logged: Callable[[], str],
    tmp_path: Path,
) -> Journey:
    """Store, fail, download, refuse, stop and clean up."""
    db = audit_db
    ready = await _ended(db, migrated_engine, task, files)
    states = await every_state(db, task, files)
    await add_export(db, task, files, at=utc_now() - timedelta(days=367))
    other = await signed_in(audit_client, "other-one@example.com")

    delivered = await fetch(other, task, ready)
    refused = [await fetch(other, task, each) for name, each in states.items() if name != "ready"]
    refused += [await fetch(other, task, each) for each in ("not-a-uuid", task.task_id)]
    refused.append(await Browser(audit_client).request("GET", export_path(task.task_id, ready)))
    make_unsafe(files.root)
    refused.append(await fetch(other, task, ready))
    make_safe(files.root)
    places = await _places(db, files)
    places |= {f"file {number}": path.name for number, path in enumerate(stored(files.root))}
    worker = create_celery_app(make_test_settings(tmp_path))
    assert worker.tasks[CLEAN_UP_TASK_EXPORTS_TASK].apply().successful()

    assert {answer.status_code for answer in refused} == {401, 404, 409, 500}
    return Journey(delivered, refused, places, await _audit_text(db))


async def test_the_markers_are_in_the_delivered_file_only(
    task: ExportTask, journey: Journey, logged: Callable[[], str]
) -> None:
    """Scenario: 記號只出現在成功的檔案裡."""
    markers = {name: name for name in MARKERS}
    secrets = markers | _people(task)
    delivered = journey.delivered

    assert (delivered.status_code, delivered.content) == (200, BODY)
    assert _found(delivered.text, secrets) == ["CANARY-content"]
    assert _found(str(delivered.headers.multi_items()), secrets) == []
    assert _found("\n".join(said(answer) for answer in journey.refused), secrets) == []
    assert _found(logged(), secrets) == []
    assert "exportCleanup" in logged()
    assert "task_export.created" in journey.audited
    assert _found(journey.audited, secrets) == []


async def test_neither_place_nor_digest_nor_name_is_told(
    journey: Journey, logged: Callable[[], str]
) -> None:
    """Scenario: 應用程式不寫儲存位置、摘要與檔名."""
    secrets = journey.places | {"name": NAME}
    headers = journey.delivered.headers

    told = [name for name, value in headers.multi_items() if NAME in value]
    assert told == ["content-disposition"]
    assert _found(str(headers.multi_items()), journey.places) == []
    assert _found("\n".join(said(answer) for answer in journey.refused), secrets) == []
    assert _found(logged(), secrets) == []
    assert _found(journey.audited, secrets) == []
    assert len(journey.places) > 10
