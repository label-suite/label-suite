"""All or nothing, and a stale ``revision`` is refused (spec task-settings "一次儲存全有或全無且
過時的版本被拒"; design D4; system-design §寫入的流程與全有或全無).

A second save with the same ``revision`` and a malformed ``revision`` are both ``409
TASK_SETTINGS_CONFLICT``. Between the comparison and the write, a change by someone else
is caught by the conditional ``UPDATE``: the stand-in repository makes that change in the
request's own transaction just before the write, so the write matches no row and the
re-read decides the answer (``409`` conflict, ``409 TASK_NOT_DRAFT``, ``403`` or ``404``).
After every refusal the task and its versions are as they were.
"""

import uuid
from collections.abc import Callable, Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import Update, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.db import get_db
from app.modules.task.models import Task, TaskMembership
from app.modules.task.repository import TaskSettingsRepository
from app.modules.task.service import (
    TaskSettingsUpdateService,
    build_task_settings_update_service,
    get_task_settings_update_service,
)
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import config_for
from tests.support.task_list import user_id_of
from tests.support.task_settings import (
    create_task,
    label_config_path,
    read_detail,
    send,
    version_count,
)

pytestmark = pytest.mark.integration

Change = Callable[[uuid.UUID, uuid.UUID], Update]


class Interfering(TaskSettingsRepository):
    """Runs ``change`` in the request's transaction right before the conditional write."""

    def __init__(self, session: AsyncSession, change: Change, leader: uuid.UUID) -> None:
        super().__init__(session)
        self._change = change
        self._leader = leader

    async def update_current(self, task_id: uuid.UUID, **kwargs: Any) -> bool:
        await self._session.execute(self._change(task_id, self._leader))
        return await super().update_current(task_id, **kwargs)


@pytest.fixture
def interfere(app: FastAPI) -> Iterator[Callable[[Change, uuid.UUID], None]]:
    def install(change: Change, leader: uuid.UUID) -> None:
        def build(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskSettingsUpdateService:
            return build_task_settings_update_service(db, tasks=Interfering(db, change, leader))

        # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D4
        app.dependency_overrides[get_task_settings_update_service] = build

    yield install
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D4
    app.dependency_overrides.pop(get_task_settings_update_service, None)


def _changed_config() -> dict[str, Any]:
    config = config_for("single_item", ["single_label"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = "upbeat"
    return config


async def _save(browser: Browser, task_id: uuid.UUID, revision: str) -> httpx.Response:
    body = {"revision": revision, "config": _changed_config(), "configFileName": None}
    return await send(browser, "PUT", label_config_path(task_id), body)


async def test_a_second_save_with_the_same_revision_is_a_conflict(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別的頁籤先存了之後再存被拒."""
    leader, task_id = await create_task(client, account_db)
    revision = (await read_detail(leader, task_id))["revision"]

    first = await _save(leader, task_id, revision)
    second = await _save(leader, task_id, revision)

    assert first.status_code == 200, first.text
    assert_error(second, 409, "TASK_SETTINGS_CONFLICT")
    assert await read_detail(leader, task_id) == first.json()["data"]
    assert await version_count(account_db, task_id) == 2


@pytest.mark.parametrize("revision", ["abc", "2026-12-17T03:15:42.123456Z"])
async def test_a_malformed_or_other_revision_is_a_conflict_not_a_schema_error(
    client: httpx.AsyncClient, account_db: AsyncSession, revision: str
) -> None:
    """Scenario: 格式不對的版本也算過時."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    assert_error(await _save(leader, task_id, revision), 409, "TASK_SETTINGS_CONFLICT")
    assert await read_detail(leader, task_id) == before


def _touch(task_id: uuid.UUID, _leader: uuid.UUID) -> Update:
    return update(Task).where(Task.id == task_id).values(updated_at=utc_now())


def _push_on(task_id: uuid.UUID, _leader: uuid.UUID) -> Update:
    return update(Task).where(Task.id == task_id).values(status="official_run_in_progress")


def _demote(task_id: uuid.UUID, leader: uuid.UUID) -> Update:
    return (
        update(TaskMembership)
        .where(TaskMembership.task_id == task_id, TaskMembership.user_id == leader)
        .values(task_role="reviewer")
    )


def _archive(task_id: uuid.UUID, leader: uuid.UUID) -> Update:
    return (
        update(Task)
        .where(Task.id == task_id)
        .values(archived_at=utc_now(), archived_by_user_id=leader)
    )


@pytest.mark.parametrize(
    ("change", "status", "code"),
    [
        (_touch, 409, "TASK_SETTINGS_CONFLICT"),
        (_push_on, 409, "TASK_NOT_DRAFT"),
        (_demote, 403, "PERMISSION_DENIED"),
        (_archive, 404, "NOT_FOUND"),
    ],
)
async def test_a_change_between_the_check_and_the_write_writes_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    interfere: Callable[[Change, uuid.UUID], None],
    change: Change,
    status: int,
    code: str,
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    interfere(change, await user_id_of(account_db, "leader@example.com"))

    response = await _save(leader, task_id, before["revision"])

    assert_error(response, status, code)
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1
