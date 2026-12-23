"""``POST /api/v1/tasks``: sends of the same creation (spec task-creation "同一次建立的重送",
"建立中途失敗就整件事回到原狀"; api-contract §Response, §錯誤 ``409``).

Within 24 hours the same account and ``Idempotency-Key`` with the same content get
``200`` and the first task, with nothing written; other content is ``409`` without the
first task's ID, whatever it holds. Later than that the key creates a new task. The
clock is the service's own: a stand-in service with a later clock is served through the
service dependency.
"""

import asyncio
import copy
import hashlib
import io
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.db import get_db
from app.core.upload_storage import UploadStorage
from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.models import TaskCreationRequest
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.schemas import TaskCreateDatasetFile, TaskCreateFields
from app.modules.task.service import TaskCreateService, get_task_create_service
from app.modules.task.service.task_create_payload import request_content
from app.modules.task.task_create_rules import TaskCreateRules
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_create import (
    MARKDOWN,
    PDF,
    FilePart,
    config_for,
    fitting_file,
    payload,
    row_counts,
    send_create,
    with_dataset,
)
from tests.support.task_list import sign_in
from tests.support.task_settings import category_of, store_fragments

pytestmark = pytest.mark.integration

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
FILES: list[FilePart] = [
    ("annotatorAttachments", "guide.pdf", PDF),
    ("annotatorAttachments", "notes.md", MARKDOWN),
]


def _task_id(response: httpx.Response, status: int = 201) -> str:
    assert response.status_code == status, response.text
    task_id: str = response.json()["data"]["taskId"]
    return task_id


def _conflict(response: httpx.Response, task_id: str) -> None:
    body = assert_error(response, 409, "TASK_CREATE_CONFLICT")
    assert body["success"] is False
    assert task_id not in response.text


class BrokenRepository(TaskCreationRepository):
    """Fails writing the rows after the task row was flushed."""

    async def add_task(self, *rows: object) -> None:
        await super().add_task(*rows)  # type: ignore[arg-type]
        raise RuntimeError("writing the guideline version failed")


def _serve(
    app: FastAPI,
    clock: Callable[[], datetime] = utc_now,
    repository: type[TaskCreationRepository] = TaskCreationRepository,
) -> None:
    def service(
        request: Request, db: Annotated[AsyncSession, Depends(get_db)]
    ) -> TaskCreateService:
        root = request.app.state.settings.upload_storage_root
        return TaskCreateService(
            db,
            storage=UploadStorage(root),
            rules=RULES,
            requests=repository(db),
            datasets=request.app.state.dataset_import_service,
            clock=clock,
        )

    # nosemgrep: label-suite-test-dependency-overrides -- T6 the clock and a failing write
    app.dependency_overrides[get_task_create_service] = service


@pytest.fixture
def stand_in(app: FastAPI) -> Iterator[FastAPI]:
    yield app
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the clock and a failing write
    app.dependency_overrides.pop(get_task_create_service, None)


@pytest.fixture
async def member(client: httpx.AsyncClient, account_db: AsyncSession) -> Browser:
    return await sign_in(client, account_db, "a@example.com")


async def test_the_same_content_again_returns_the_first_task(
    member: Browser, account_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-02-S208] Scenario: 重送相同內容拿到原本那一個."""
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, files=FILES, key=key))
    files = sorted(p for p in (tmp_path / "uploads").rglob("*") if p.is_file())
    before = await row_counts(account_db)

    again = await send_create(member, files=FILES, key=key)

    assert _task_id(again, 200) == first
    assert again.json()["data"] == {"taskId": first, "datasetRecordCount": 100}
    assert "location" not in again.headers
    assert await row_counts(account_db) == before
    assert sorted(p for p in (tmp_path / "uploads").rglob("*") if p.is_file()) == files


async def test_other_content_with_the_same_key_is_a_conflict(
    member: Browser, account_db: AsyncSession
) -> None:
    """[03-02-S209] Scenario: 重送不同內容回報衝突 (a changed sample, swapped files)."""
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, payload(samplingValue=12), FILES, key=key))

    _conflict(await send_create(member, payload(samplingValue=13), FILES, key=key), first)
    _conflict(await send_create(member, payload(samplingValue=12), FILES[::-1], key=key), first)

    counts = await row_counts(account_db)
    assert counts["task"] == 1


async def test_a_replay_is_compared_with_what_was_sent_not_with_what_was_stored(
    member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: 重送以送來的內容比對."""
    chosen = ["entity_recognition"]
    config = config_for("single_item", chosen)
    on = payload(categories=[category_of(chosen[0])], outputTypes=chosen, config=config)
    off = copy.deepcopy(on)
    off["config"]["outputs"][0]["config"]["allow_bypass"] = False
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, off, key=key))

    assert _task_id(await send_create(member, off, key=key), 200) == first
    _conflict(await send_create(member, on, key=key), first)

    assert (await row_counts(account_db))["task"] == 1


async def test_a_creation_from_before_a_rule_is_still_answered(
    app: FastAPI, member: Browser, account_db: AsyncSession
) -> None:
    """A task whose step was accepted before the step limit: its request can be sent again.

    The rule refuses such a request now, so the task is created with a step that fits, and its
    settings and digest are then stored as the build before the rule stored them.
    """
    chosen = ["single_dimension"]
    fits = payload(
        categories=[category_of(chosen[0])],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    refused = copy.deepcopy(fits)
    refused["config"]["outputs"][0]["config"]["step"] = 7
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, fits, key=key))
    await store_fragments(account_db, uuid.UUID(first), single_dimension={"step": 7})
    record = (await account_db.scalars(select(TaskCreationRequest))).one()
    file = fitting_file(refused)
    sent = TaskCreateDatasetFile(
        index=0,
        filename=file.name,
        byte_size=len(file.content),
        sha256=hashlib.sha256(file.content).hexdigest(),
        stream=io.BytesIO(file.content),
    )
    fields = TaskCreateFields.model_validate(with_dataset(refused)[0])
    record.request_digest = app.state.dataset_import_service.request_digest(
        record.user_id, key, request_content(fields, (), (sent,))
    )
    await account_db.commit()
    before = await row_counts(account_db)

    again = await send_create(member, refused, key=key)
    new = await send_create(member, refused)

    assert _task_id(again, 200) == first
    body = assert_status(new, 400, "TASK_CREATE_INVALID")
    assert [(e["field"], e["code"]) for e in body["errors"]] == [
        ("payload.config.outputs.0.config.step", "step_exceeds_range")
    ]
    assert await row_counts(account_db) == before


async def test_other_content_is_a_conflict_even_when_it_breaks_a_rule(member: Browser) -> None:
    """Scenario: 不同內容就算不合規則也是衝突."""
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, key=key))

    _conflict(await send_create(member, payload(samplingValue=0), key=key), first)


async def test_after_twenty_four_hours_the_key_creates_a_new_task(
    stand_in: FastAPI, member: Browser, account_db: AsyncSession
) -> None:
    """[03-02-S202] Scenario: 重送超過二十四小時不保證同一個."""
    key = str(uuid.uuid4())
    first = _task_id(await send_create(member, key=key))
    _serve(stand_in, clock=lambda: utc_now() + timedelta(hours=24, seconds=1))

    second = _task_id(await send_create(member, key=key))

    assert second != first
    assert (await row_counts(account_db))["task"] == 2


async def test_two_simultaneous_sends_of_one_creation_make_one_task(
    member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: 同時送出兩次同一次建立只建一個."""
    key = str(uuid.uuid4())

    responses = await asyncio.gather(
        send_create(member, files=FILES, key=key), send_create(member, files=FILES, key=key)
    )

    assert sorted(r.status_code for r in responses) == [200, 201], [r.text for r in responses]
    assert len({r.json()["data"]["taskId"] for r in responses}) == 1
    assert (await row_counts(account_db))["task"] == 1


async def test_different_accounts_may_use_the_same_key(
    client: httpx.AsyncClient, member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: 不同的人用同一個識別各自建立."""
    other = await sign_in(client, account_db, "b@example.com")
    key = str(uuid.uuid4())

    one = _task_id(await send_create(member, payload(samplingValue=12), key=key))
    two = _task_id(await send_create(other, payload(samplingValue=13), key=key))

    assert one != two


async def test_a_creation_that_failed_may_be_sent_again(
    stand_in: FastAPI, member: Browser, account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 失敗之後同一次建立可以再送."""
    key = str(uuid.uuid4())
    _serve(stand_in, repository=BrokenRepository)
    assert_error(await send_create(member, files=FILES, key=key), 500, "INTERNAL_ERROR")
    # nosemgrep: label-suite-test-dependency-overrides -- T6 back to the real write
    stand_in.dependency_overrides.pop(get_task_create_service, None)

    _task_id(await send_create(member, files=FILES, key=key))

    assert (await row_counts(account_db))["task"] == 1
