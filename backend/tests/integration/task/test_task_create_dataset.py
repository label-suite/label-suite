"""``POST /api/v1/tasks`` with a dataset: what one creation stores (spec task-creation
"建立任務時就匯入並定版", "總筆數以平台數的為準"; dataset-ingestion "每個檔案一份個資審查").
"""

import uuid
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.upload_storage import UploadStorage
from app.modules.dataset.models import Dataset, DatasetVersion
from app.modules.dataset.stored_files import review_scope, source_scope
from app.modules.task.models import Task, TaskConfigVersion
from tests.factories.datasets import CANARIES, stored_items
from tests.support.browser import Browser
from tests.support.datasets import statements
from tests.support.task_create import (
    PDF,
    form_parts,
    payload,
    row_counts,
    send_create,
    stored_files,
)
from tests.support.task_create_dataset import (
    assert_no_canary,
    batches_of,
    canary_request,
    dataset_counts,
    plain_file,
    send_dataset,
)
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


async def _bound(
    db: AsyncSession, response: httpx.Response
) -> tuple[Task, DatasetVersion, Dataset]:
    assert response.status_code == 201, response.text
    await db.rollback()
    task = await db.get_one(Task, uuid.UUID(response.json()["data"]["taskId"]))
    assert task.dataset_version_id is not None
    version = await db.get_one(DatasetVersion, task.dataset_version_id)
    return task, version, await db.get_one(Dataset, version.dataset_id)


async def test_a_task_is_created_with_a_sealed_dataset(
    member: Browser, audit_db: AsyncSession
) -> None:
    """[05-03-S51] Scenario: 建立任務時就定版."""
    response = await send_dataset(member, [plain_file(100)], samplingValue=10)

    task, version, dataset = await _bound(audit_db, response)
    creator = await user_id_of(audit_db, "a@example.com")
    assert response.json()["data"] == {"taskId": str(task.id), "datasetRecordCount": 100}
    assert response.headers["Location"] == f"/api/v1/tasks/{task.id}"
    assert (version.state, version.version_no) == ("sealed", 1)
    assert dataset.created_by_user_id == creator
    assert task.created_at == version.created_at == version.sealed_at == dataset.created_at
    [record] = (await audit_db.scalars(select(AuditEvent))).all()
    assert (record.action, record.task_id, record.actor_user_id, record.target_id) == (
        "dataset_version.sealed",
        task.id,
        creator,
        str(version.id),
    )
    assert (await dataset_counts(audit_db))["dataset_item"] == 100


async def test_the_stored_count_is_the_platforms_own(
    member: Browser, audit_db: AsyncSession
) -> None:
    """[03-02-S267] Scenario: 總筆數以平台數的為準 (the accepted half)."""
    response = await send_dataset(
        member, [plain_file(50)], datasetRecordCount=100, samplingValue=20
    )

    task, _, _ = await _bound(audit_db, response)
    assert response.json()["data"]["datasetRecordCount"] == 50
    config = await audit_db.get_one(TaskConfigVersion, task.current_config_version_id)
    assert config.config_payload["dataset_record_count"] == 50


async def test_each_review_keeps_who_and_when(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[05-03-S53] Scenario: 個資審查記下誰與什麼時候."""
    files = [
        plain_file(name="a.json", basis="First reasons."),
        plain_file(name="b.json", basis="Second reasons.", evidence=("proof.pdf", PDF)),
    ]

    response = await send_dataset(member, files)

    task, version, dataset = await _bound(audit_db, response)
    creator = await user_id_of(audit_db, "a@example.com")
    first, second = await batches_of(audit_db, version.id)
    assert (first.review_basis, first.review_evidence) == ("First reasons.", None)
    assert second.review_basis == "Second reasons."
    for batch in (first, second):
        assert (batch.reviewed_by_user_id, batch.reviewed_at) == (creator, task.created_at)
        assert batch.reviewed_at.utcoffset() == timedelta(0)
    storage = UploadStorage(tmp_path / "uploads")
    assert second.review_evidence is not None
    with storage.open(review_scope(dataset.id), second.review_evidence["object_key"]) as stored:
        assert stored.read() == PDF
    for batch, file in zip((first, second), files, strict=True):
        with storage.open(source_scope(dataset.id), batch.source_ref) as stored:
            assert stored.read() == file.content


async def test_the_answer_is_only_the_task_and_the_total(
    member: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 帶資料集建立時回應只有總筆數 (the accepted half)."""
    files, roles = canary_request()

    response = await send_dataset(member, files, fieldRoles=roles)

    _, version, _ = await _bound(audit_db, response)
    assert set(response.json()["data"]) == {"taskId", "datasetRecordCount"}
    assert_no_canary(response)
    items = await stored_items(audit_db, version.id)
    assert [item.answer for item in items] == [{CANARIES["answer_column"]: CANARIES["answer"]}] * 3


async def test_the_settings_hold_no_protected_column(
    member: Browser, audit_db: AsyncSession
) -> None:
    files, roles = canary_request()

    task, _, _ = await _bound(audit_db, await send_dataset(member, files, fieldRoles=roles))

    config = await audit_db.get_one(TaskConfigVersion, task.current_config_version_id)
    assert "CANARY" not in str(config.config_payload)


async def test_attachments_and_the_dataset_are_stored_together(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    response = await send_dataset(
        member, [plain_file()], attachments=[("annotatorAttachments", "guide.pdf", PDF)]
    )

    await _bound(audit_db, response)
    assert len(stored_files(tmp_path / "uploads")) == 2


async def test_the_old_form_still_creates_a_task_without_a_dataset(
    member: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 舊表單照常建立 (the platform half)."""
    response = await send_create(member, parts=form_parts(payload()))

    assert response.status_code == 201, response.text
    assert response.json()["data"]["datasetRecordCount"] is None
    assert set((await dataset_counts(audit_db)).values()) == {0}
    assert set((await row_counts(audit_db)).values()) == {1}
    assert (await audit_db.scalars(select(Task.dataset_version_id))).all() == [None]


async def test_the_faster_settings_are_on_before_the_first_row(
    app: FastAPI, member: Browser
) -> None:
    """SQLite looks at them when the write begins; PostgreSQL has none (``bulk_write``)."""
    with statements(app.state.engine) as sent:
        response = await send_dataset(member, [plain_file()])

    assert response.status_code == 201, response.text
    if app.state.engine.dialect.name != "sqlite":
        assert not [one for one in sent if one.startswith("PRAGMA")]
        return
    writes = [at for at, one in enumerate(sent) if one.startswith("INSERT INTO")]
    assert "INSERT INTO task " in sent[writes[0]]
    assert sent.index("PRAGMA temp_store = MEMORY") < writes[0]
    assert sent.index("PRAGMA temp_store = DEFAULT") > writes[-1]
