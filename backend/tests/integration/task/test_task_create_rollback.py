"""``POST /api/v1/tasks``: a failure part way leaves nothing (spec task-creation "建立中途失敗
就整件事回到原狀"; api-contract §錯誤 ``500``).

A stand-in service is served through the service dependency: once with a repository that
fails while writing the rows, once with a storage that fails on the second attachment.
Either way the answer is ``500 INTERNAL_ERROR`` without a task ID, the task list shows no
new task, the five creation tables are empty and the upload storage holds no file.
"""

import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, BinaryIO

import httpx
import pytest
from fastapi import Depends, FastAPI, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
)
from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.service import TaskCreateService, get_task_create_service
from app.modules.task.task_create_rules import TaskCreateRules
from tests.support.profile import assert_error
from tests.support.task_create import MARKDOWN, PDF, FilePart, assert_nothing_written, send_create
from tests.support.task_list import item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
FILES: list[FilePart] = [
    ("annotatorAttachments", "guide.pdf", PDF),
    ("reviewerAttachments", "notes.md", MARKDOWN),
]


class BrokenRepository(TaskCreationRepository):
    """Fails writing the versions after the task row was flushed."""

    async def add_task(self, *rows: object) -> None:
        await super().add_task(*rows)  # type: ignore[arg-type]
        raise RuntimeError("writing the guideline version failed")


class SecondStageFails(UploadStorage):
    """The real storage, failing to store the second attachment of a batch."""

    def begin(self, scope: UploadScope) -> UploadBatch:
        batch = super().begin(scope)
        stage = batch.stage
        staged = 0

        def second_fails(content: BinaryIO, filename: str, policy: UploadPolicy) -> StoredUpload:
            nonlocal staged
            staged += 1
            if staged == 2:
                raise UploadStorageError("stage_failed")
            return stage(content, filename, policy)

        batch.stage = second_fails  # type: ignore[method-assign]
        return batch


@pytest.fixture(params=["writing the rows", "storing the second attachment"])
def failing(app: FastAPI, request: pytest.FixtureRequest) -> Iterator[str]:
    def service(http: Request, db: Annotated[AsyncSession, Depends(get_db)]) -> TaskCreateService:
        root = http.app.state.settings.upload_storage_root
        datasets = http.app.state.dataset_import_service
        if request.param == "writing the rows":
            return TaskCreateService(
                db,
                storage=UploadStorage(root),
                rules=RULES,
                requests=BrokenRepository(db),
                datasets=datasets,
            )
        return TaskCreateService(db, storage=SecondStageFails(root), rules=RULES, datasets=datasets)

    # nosemgrep: label-suite-test-dependency-overrides -- T6 a failing write or storage
    app.dependency_overrides[get_task_create_service] = service
    yield str(request.param)
    # nosemgrep: label-suite-test-dependency-overrides -- T6 a failing write or storage
    app.dependency_overrides.pop(get_task_create_service, None)


async def test_a_failure_part_way_leaves_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path, failing: str
) -> None:
    """[03-02-S206] Scenario: 建立中途失敗就全部回到原狀."""
    member = await sign_in(client, account_db, "a@example.com")
    key = str(uuid.uuid4())

    response = await send_create(member, files=FILES, key=key)

    body = assert_error(response, 500, "INTERNAL_ERROR")
    assert body["success"] is False
    assert "taskId" not in response.text
    assert item_ids(await list_tasks(member)) == []
    await assert_nothing_written(account_db, tmp_path / "uploads")
