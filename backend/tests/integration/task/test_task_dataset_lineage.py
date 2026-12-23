"""``GET /api/v1/tasks/{taskId}/task-dataset-lineage`` (spec dataset-lineage; api-contract
§getTaskDatasetLineage).

Every dataset is made through ``createTask``; its protected columns, values, reasons and
documents carry canaries, so whatever the endpoint gave away would show.
"""

import hashlib
import re
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.worker_db import WorkerDatabase
from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.dataset.service.scoring_access import ScoringReader
from app.modules.dataset.service.sealing import DatasetSealingService
from app.modules.task.models import Task
from tests.conftest import make_test_database_settings
from tests.factories.datasets import (
    DIGEST_KEY,
    SourceFile,
    import_context,
    source_file,
)
from tests.factories.tasks import add_draft_without_dataset, add_membership
from tests.support.browser import Browser
from tests.support.dataset_drafts import draft_service
from tests.support.profile import assert_error
from tests.support.publications import overview_path, send_publication
from tests.support.task_create_dataset import (
    assert_no_canary,
    canary_request,
    plain_file,
    send_dataset,
)
from tests.support.task_list import set_task_cell, sign_in, user_id_of
from tests.support.task_settings import detail_path

pytestmark = pytest.mark.integration

VERSION_KEYS = {
    "datasetId",
    "versionId",
    "versionNo",
    "parentVersionNo",
    "state",
    "digest",
    "createdAt",
    "sealedAt",
    "itemCount",
    "sources",
}
SOURCE_KEYS = {"ordinal", "digest", "recordPath", "preprocessingVersion", "itemCount"}
HEX = re.compile(r"[0-9a-f]{64}")


def _path(task_id: object) -> str:
    return f"/api/v1/tasks/{task_id}/task-dataset-lineage"


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _created(response: httpx.Response) -> uuid.UUID:
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


async def _canary_task(leader: Browser) -> uuid.UUID:
    files, roles = canary_request()
    return await _created(await send_dataset(leader, files, fieldRoles=roles))


async def _version(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    response = await browser.request("GET", _path(task_id))
    assert response.status_code == 200, response.text
    version: dict[str, Any] = response.json()["data"]["version"]
    return version


async def test_only_a_project_leader_reads_it(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, leader: Browser, tmp_path: Path
) -> None:
    """[05-03-S58] Scenario: 來源資訊只有專案負責人讀得到."""
    task_id = await _canary_task(leader)
    others = {
        "reviewer": (403, "PERMISSION_DENIED"),
        "annotator": (403, "PERMISSION_DENIED"),
        None: (404, "NOT_FOUND"),
    }
    [stored] = (await audit_db.execute(select(DatasetImportBatch))).scalars().all()
    ref = stored.source_ref

    allowed = await leader.request("GET", _path(task_id))
    assert allowed.status_code == 200
    assert ref not in allowed.text and "Ref" not in allowed.text
    for role, (status, code) in others.items():
        system = "user" if role else "super_admin"
        browser = await sign_in(
            audit_client, audit_db, f"{role or 'outsider'}@example.com", system_role=system
        )
        if role is not None:
            user = await user_id_of(audit_db, f"{role or 'outsider'}@example.com")
            await add_membership(audit_db, task_id=task_id, user_id=user, task_role=role)  # type: ignore[arg-type]
        for locale in ("en", "zh-TW"):
            refused = await browser.request(
                "GET", _path(task_id), headers={"Accept-Language": locale}
            )
            assert_error(refused, status, code)
            assert_no_canary(refused)
            assert "made-up" not in refused.text

    version_id = (await audit_db.scalars(select(Task.dataset_version_id))).one()
    assert version_id is not None
    await audit_db.rollback()
    worker = WorkerDatabase(make_test_database_settings(tmp_path))
    try:
        with worker.session() as session:
            grants: Any = {"tests.scoring": frozenset({"other_values"})}
            [found] = ScoringReader(session, "tests.scoring", grants).source_refs(version_id)
        assert found.source_ref == ref
    finally:
        worker.dispose()


async def test_with_the_cell_off_reading_stops_and_creating_does_not(
    leader: Browser, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格被關掉."""
    task_id = await _created(await send_dataset(leader, [plain_file()]))
    await set_task_cell(matrix_db, "project_leader", "dataset.ingestion.view", False)

    assert_error(await leader.request("GET", _path(task_id)), 403, "PERMISSION_DENIED")
    assert (await send_dataset(leader, [plain_file()])).status_code == 201


async def test_signed_out_missing_malformed_and_archived(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, leader: Browser
) -> None:
    """Scenario: 未登入或找不到任務."""
    task_id = await _created(await send_dataset(leader, [plain_file()]))
    assert_error(await Browser(audit_client).request("GET", _path(task_id)), 401, "AUTH_REQUIRED")
    creator = await user_id_of(audit_db, "leader@example.com")
    await audit_db.execute(
        update(Task)
        .where(Task.id == task_id)
        .values(archived_at=utc_now(), archived_by_user_id=creator)
    )
    await audit_db.commit()

    bodies = []
    for path in (task_id, uuid.uuid4(), "not-a-uuid"):
        body = assert_error(await leader.request("GET", _path(path)), 404, "NOT_FOUND")
        bodies.append({k: v for k, v in body.items() if k not in ("traceId", "timestamp")})
    assert bodies[0] == bodies[1] == bodies[2]


async def test_two_source_files(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 帶兩個來源檔的任務."""
    files, roles = canary_request(98)
    empty = source_file(b"[]", name="empty.json", basis="CANARY")

    task_id = await _created(await send_dataset(leader, [*files, empty], fieldRoles=roles))

    response = await leader.request("GET", _path(task_id))
    assert response.headers["Cache-Control"] == "private, no-store"
    data = response.json()["data"]
    assert set(data) == {"version"}
    version = data["version"]
    assert set(version) == VERSION_KEYS
    assert (version["versionNo"], version["parentVersionNo"], version["state"]) == (
        1,
        None,
        "sealed",
    )
    assert version["itemCount"] == 98
    assert [set(source) for source in version["sources"]] == [SOURCE_KEYS] * 2
    assert [
        (s["ordinal"], s["recordPath"], s["preprocessingVersion"], s["itemCount"])
        for s in version["sources"]
    ] == [(1, "$", "dataset-reader/2", 98), (2, "$", "dataset-reader/2", 0)]
    for digest in (version["digest"], *(source["digest"] for source in version["sources"])):
        assert HEX.fullmatch(digest)
    assert_no_canary(response)
    row = (await audit_db.scalars(select(DatasetVersion))).one()
    batches = (await audit_db.scalars(select(DatasetImportBatch))).all()
    for salt in (row.digest_salt, *(batch.source_digest_salt for batch in batches)):
        assert salt not in response.text


async def test_the_file_name_and_size_are_told_to_nobody(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 檔名對專案負責人也不說 (05-03 §誰讀得到什麼; 05-03-S68 belongs to #1200)."""
    name = "CANARY-FILE-NAME.json"
    created = await send_dataset(leader, [plain_file(5, name=name)])
    task_id = await _created(created)
    refused = await send_dataset(leader, [source_file(b"[{]", public=["text"], name=name)])
    assert refused.status_code == 400
    [stored] = (await audit_db.scalars(select(DatasetImportBatch))).all()
    assert stored.source_name == name

    responses = [created, refused, await leader.request("GET", _path(task_id))]
    for path in (f"/api/v1/tasks/{task_id}", overview_path(task_id), detail_path(task_id)):
        responses.append(await leader.request("GET", path))
    assert [r.status_code for r in responses[2:]] == [200] * 4
    responses.append(await send_publication(leader, task_id))

    for response in responses:
        said = response.text + str(response.headers)
        assert "CANARY-FILE-NAME" not in said
        assert not re.search(r"(?i)sourceName|byteSize|fileSize", said)


async def test_a_task_without_a_dataset(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 沒有資料集的任務."""
    user = await user_id_of(audit_db, "leader@example.com")
    task_id = (await add_draft_without_dataset(audit_db, user)).id

    response = await leader.request("GET", _path(task_id))

    assert (response.status_code, response.json()["data"]) == (200, {"version": None})


async def test_the_same_files_in_two_tasks(leader: Browser) -> None:
    """Scenario: 相同檔案的兩個任務."""
    one = await _created(await send_dataset(leader, [plain_file()]))
    two = await _created(await send_dataset(leader, [plain_file()]))

    first, again, other = [await _version(leader, task) for task in (one, one, two)]

    assert first == again
    assert first["digest"] != other["digest"]
    assert first["sources"][0]["digest"] != other["sources"][0]["digest"]


async def test_only_the_version_in_use_can_be_read(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 換過版本之後看不到舊版本.

    No endpoint replaces files yet (#1200), so the successor is made and bound by the services.
    """
    old = plain_file(name="CANARY-OLD.json")
    task_id = await _created(await send_dataset(leader, [old, plain_file(name="kept.json")]))
    first = await _version(leader, task_id)
    base = uuid.UUID(first["versionId"])
    context = import_context(await user_id_of(audit_db, "leader@example.com"), task_id=task_id)
    successor = await draft_service(tmp_path / "uploads").open_successor(
        audit_db, base, [2], None, None, context
    )
    await DatasetSealingService(DIGEST_KEY).seal(audit_db, successor, context.for_sealing())
    await audit_db.execute(
        update(Task).where(Task.id == task_id).values(dataset_version_id=successor)
    )
    await audit_db.commit()

    response = await leader.request("GET", _path(task_id))

    version = response.json()["data"]["version"]
    assert (version["versionNo"], version["parentVersionNo"]) == (2, 1)
    assert [source["ordinal"] for source in version["sources"]] == [1]
    assert first["sources"][0]["digest"] not in response.text
    assert first["digest"] not in response.text
    assert first["versionId"] not in response.text


async def test_the_platform_cannot_be_used_to_try_out_an_answer(
    audit_client: httpx.AsyncClient, leader: Browser, audit_db: AsyncSession
) -> None:
    """[05-03-S63] Scenario: 經由平台也試不出答案 (dataset-protected-content).

    Another member knows the public content, the file name and both digests of the target.
    """

    def guess(answer: str) -> SourceFile:
        rows = [{"text": "public", "label": answer}, {"text": "public 2", "label": answer}]
        return source_file(rows, public=["text"], answer=["label"], name="target.json")

    answers = ("positive", "negative", "neutral")
    target = await _version(leader, await _created(await send_dataset(leader, [guess("positive")])))
    digests = {target["digest"], target["sources"][0]["digest"]}
    other = await sign_in(audit_client, audit_db, "other@example.com")

    for browser in (other, leader):
        for answer in answers:
            tried = await _version(
                browser, await _created(await send_dataset(browser, [guess(answer)]))
            )
            assert not digests & {tried["digest"], tried["sources"][0]["digest"]}
    plain = {hashlib.sha256(guess(answer).content).hexdigest() for answer in answers}
    assert not digests & plain
