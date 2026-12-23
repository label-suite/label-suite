"""A save that cannot build its response writes nothing (spec task-settings "一次儲存全有或全無
且過時的版本被拒"; system-design §寫入的流程與全有或全無).

The settings returned by a save are read inside the save's transaction, before the commit.
When that read fails (here a stand-in reader raises a database error after the write), the
caller gets ``500`` and the task, its ``revision`` and its configuration versions are as
they were, so a retry with the same ``revision`` still applies.
"""

import copy
from collections.abc import Callable, Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.schemas import TaskSettingsDetailData
from app.modules.task.service import (
    TaskSettingsService,
    TaskSettingsUpdateService,
    build_task_settings_update_service,
    get_task_settings_update_service,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    label_config_path,
    read_detail,
    send,
    version_count,
)

pytestmark = pytest.mark.integration


class FailingReader(TaskSettingsService):
    """Fails the read-back of a save, as a lost connection would."""

    async def detail(self, grant: AccessGrant) -> TaskSettingsDetailData:
        raise OperationalError("SELECT", {}, Exception("connection lost"))


@pytest.fixture
def failing_read(app: FastAPI) -> Iterator[None]:
    def build(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskSettingsUpdateService:
        return build_task_settings_update_service(db, reader=FailingReader(db))

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D7
    app.dependency_overrides[get_task_settings_update_service] = build
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D7
    app.dependency_overrides.pop(get_task_settings_update_service, None)


def _label_body(detail: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    config = copy.deepcopy(detail["config"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = "upbeat"
    return "label", {"revision": detail["revision"], "config": config, "configFileName": None}


def _basic_body(detail: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "basic", {
        "revision": detail["revision"],
        "name": "A better name",
        "categories": ["classification", "generation"],
        "inputType": detail["inputType"],
        "outputTypes": ["single_label", "free_text"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
        "acknowledgeResets": True,
    }


@pytest.mark.parametrize("build_body", [_label_body, _basic_body])
async def test_a_failed_read_back_writes_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    failing_read: None,
    build_body: Callable[[dict[str, Any]], tuple[str, dict[str, Any]]],
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    kind, body = build_body(before)
    path = label_config_path(task_id) if kind == "label" else basic_info_path(task_id)

    response = await send(leader, "PUT", path, body)

    assert_status(response, 500, "INTERNAL_ERROR")
    assert await read_detail(leader, task_id) == before
    assert await version_count(account_db, task_id) == 1
    task = await stored_task(account_db, task_id)
    assert (task.name, task.sampling_value) == ("Sentiment review", 12)
