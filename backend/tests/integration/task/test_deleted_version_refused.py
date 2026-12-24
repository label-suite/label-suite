"""Nobody gets, binds or publishes a version whose content is deleted (#1295).

Specs dataset-version "刪掉的資料讀不到" and dataset-item-source "任務只能用已定版的版本發布". How a
draft is refused is in ``test_bound_dataset_source.py``.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

import app.modules.dataset.service as dataset_service
from app.core.upload_storage import UploadNotFoundError, UploadStorage
from app.modules.dataset.models import DatasetImportBatch
from app.modules.dataset.repository.private_items import ProtectedItemReader
from app.modules.dataset.service import (
    ColumnNeeds,
    DatasetDraftError,
    DatasetVersionGoneError,
    KeptFiles,
    KeptScan,
    sealed_version,
)
from app.modules.dataset.stored_files import source_scope
from app.modules.task.models import Task
from app.modules.task.repository import TaskSettingsRepository
from tests.factories.datasets import import_context, stored_items
from tests.support.dataset_change import Draft, create_draft
from tests.support.dataset_drafts import draft_service
from tests.support.publications import FIRST_ROUND, add_team, send_publication
from tests.support.task_create_dataset import canary_request, plain_file
from tests.support.task_list import sign_in, stored_task, user_id_of
from tests.support.version_removal import Removals, Version, removals, versions_of

pytestmark = pytest.mark.integration


@pytest.fixture
async def worker(audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[Removals]:
    with removals(tmp_path) as running:
        yield running


@pytest.fixture
async def draft(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Draft:
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    files, roles = canary_request(3)
    draft = await create_draft(leader, files, fieldRoles=roles)
    response = await draft.replace([], [plain_file(2)], fieldRoles={"text": "input"})
    assert response.status_code == 200, response.text
    return draft


type Reading = Callable[[AsyncSession, uuid.UUID], Awaitable[object]]


def _kept(version_id: uuid.UUID) -> KeptFiles:
    return KeptFiles(version_id=version_id, ordinals=(1,), columns="0" * 64)


READINGS: dict[str, Reading] = {
    "version_preview": dataset_service.version_preview,
    "first_public_record": lambda db, v: dataset_service.first_public_record(db, v, ["text"]),
    "kept_files": lambda db, v: dataset_service.kept_files(db, v, [1]),
    "check_kept": lambda db, v: dataset_service.check_kept(db, _kept(v), ColumnNeeds(), KeptScan()),
    "check_version": lambda db, v: dataset_service.check_version(db, v, ColumnNeeds(), KeptScan()),
    "usable_columns": dataset_service.usable_columns,
    "version_lineage": dataset_service.version_lineage,
    "version_item_count": dataset_service.version_item_count,
    "version_item_ids": dataset_service.version_item_ids,
    "version_answer_gaps": lambda db, v: dataset_service.version_answer_gaps(
        db, v, with_positions=True
    ),
}


async def test_a_deleted_version_cannot_be_read(
    draft: Draft, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """[05-03-S46] Scenario: 內容已刪除的版本讀不到."""
    [old, _] = await versions_of(audit_db, draft.id)
    items = [item.item_id for item in await stored_items(audit_db, old.id)]
    batch = DatasetImportBatch.dataset_version_id == old.id
    [key] = (await audit_db.scalars(select(DatasetImportBatch.source_ref).where(batch))).all()
    for read in READINGS.values():
        assert await read(audit_db, old.id) is not None

    await worker.remove(old.id)

    for read in READINGS.values():
        with pytest.raises(DatasetVersionGoneError) as gone:
            await read(audit_db, old.id)
        assert gone.value.version_id == old.id
        assert "CANARY" not in str(gone.value)
    facts = await dataset_service.version_facts(audit_db, old.id)
    assert facts is not None
    assert (facts.sealed, facts.item_count) == (False, 0)
    assert await dataset_service.public_values(audit_db, items, ["text"]) == {}
    with pytest.raises(LookupError):
        await dataset_service.version_column_facts(audit_db, old.id)
    with Session(worker.engine) as db:
        reader = ProtectedItemReader(db)
        assert list(reader.answers(items)) == []
        assert list(reader.other_values(items)) == []
        assert reader.source_refs(old.id) == []
    with pytest.raises(UploadNotFoundError):
        UploadStorage(tmp_path / "uploads").open(source_scope(old.dataset_id), key)


async def test_a_deleted_version_can_neither_be_bound_nor_published(
    draft: Draft, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """[05-03-S41] Scenario: 任務只能綁已定版的版本, the one whose content is deleted."""
    [old, _] = await versions_of(audit_db, draft.id)
    await worker.remove(old.id)
    before = (await stored_task(audit_db, draft.id)).dataset_version_id

    bound = await TaskSettingsRepository(audit_db).bind_dataset(
        draft.id, old.id, sealed_version(old.id), expected=before
    )
    await audit_db.commit()

    assert bound is False
    assert (await stored_task(audit_db, draft.id)).dataset_version_id == before
    await _refuses_to_go_on_from(audit_db, tmp_path, old)

    # Nothing in the application can do this; the database lets it, like a draft.
    values = update(Task).where(Task.id == draft.id).values(dataset_version_id=old.id)
    await audit_db.execute(values)
    await audit_db.commit()
    await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    response = await send_publication(draft.leader, draft.id, FIRST_ROUND)

    body: dict[str, Any] = response.json()
    assert (response.status_code, body["code"]) == (400, "TASK_PUBLICATION_INVALID"), body
    assert "dataset_not_ready" in {error["code"] for error in body["errors"]}
    assert (await stored_task(audit_db, draft.id)).current_run_cycle_id is None


async def _refuses_to_go_on_from(db: AsyncSession, root: Path, old: Version) -> None:
    """Neither a successor nor a second sealing starts from it."""
    user_id = await user_id_of(db, "leader@example.com")
    service = draft_service(root / "uploads")
    with pytest.raises(DatasetDraftError) as refused:
        await service.open_successor(db, old.id, [1], None, None, import_context(user_id))
    assert refused.value.reason == "not_sealed"
    await db.rollback()
    with pytest.raises(DatasetDraftError) as refused:
        await service.discard(db, old.id)
    assert refused.value.reason == "not_a_draft"
    await db.rollback()
