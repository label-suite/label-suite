"""The order of a task's columns is the one of its source file, on both databases.

Spec task-settings "讀取任務設定只回存著的設定值與版本" (``fieldOrder``) and system-design
§欄位的順序. PostgreSQL sorts the keys of an object by length and then by letter, and a browser
puts ``"1"`` before ``"2"``, so the names here are the ones either of them would swap.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskConfigVersion
from tests.factories.datasets import source_file
from tests.factories.tasks import add_membership, add_task
from tests.support.browser import Browser
from tests.support.task_create import config_for, form_parts, payload, send_create
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import Role, add_creator, sign_in, user_id_of
from tests.support.task_settings import (
    basic_info_path,
    label_config_path,
    read_detail,
    send,
    stored_settings,
    version_count,
)

pytestmark = pytest.mark.integration

PAIR = {"inputType": "item_pair", "config": config_for("item_pair", ["single_label"])}


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _pair_task(leader: Browser, first: str, second: str, *rest: str) -> uuid.UUID:
    """Create an item-pair task whose file has the columns in the order given."""
    columns = [first, second, *rest]
    records = [{name: f"{name} {row}" for name in columns} for row in (1, 2, 3)]
    # The roles are sent the other way round: the request's order is not the file's.
    roles = {second: "input", first: "input", **dict.fromkeys(rest, "unused")}
    response = await send_dataset(
        leader, [source_file(records, public=columns)], fieldRoles=roles, **PAIR
    )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


def _basic_info(detail: dict[str, Any], **changes: Any) -> dict[str, Any]:
    names = ("revision", "name", "categories", "inputType", "outputTypes", "fieldRoles")
    kept = {name: detail[name] for name in (*names, "listTitle", "threadFields")}
    return {**kept, "acknowledgeResets": False, **changes}


async def test_the_order_is_the_source_files(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, leader: Browser
) -> None:
    """Scenario: 欄位的順序照來源檔."""
    numbers = await _pair_task(leader, "2", "1", "note")
    words = await _pair_task(leader, "hypothesis", "text")
    reviewer = await sign_in(audit_client, audit_db, "r@example.com", Role(numbers, "reviewer"))

    for browser in (leader, reviewer):
        detail = await read_detail(browser, numbers)
        assert detail["fieldOrder"] == ["2", "1"]
        assert set(detail["fieldRoles"]) == {"2", "1"}
    assert (await read_detail(leader, words))["fieldOrder"] == ["hypothesis", "text"]


async def test_the_first_file_with_records_decides(leader: Browser) -> None:
    empty = source_file(b"[]", public=["1", "2"])
    rows = [{"2": "a", "1": "b"}, {"2": "c", "1": "d"}]
    roles = {"1": "input", "2": "input"}

    response = await send_dataset(
        leader, [empty, source_file(rows, public=["2", "1"])], fieldRoles=roles, **PAIR
    )

    assert response.status_code == 201, response.text
    task_id = uuid.UUID(response.json()["data"]["taskId"])
    assert (await read_detail(leader, task_id))["fieldOrder"] == ["2", "1"]


async def test_a_save_keeps_the_stored_order(leader: Browser, audit_db: AsyncSession) -> None:
    task_id = await _pair_task(leader, "2", "1", "note")
    detail = await read_detail(leader, task_id)
    swapped = {"1": "input", "2": "input"}

    same = await send(
        leader, "PUT", basic_info_path(task_id), _basic_info(detail, fieldRoles=swapped)
    )

    assert same.status_code == 200, same.text
    assert same.json()["data"] == detail
    assert await version_count(audit_db, task_id) == 1
    detail["config"]["item_names"] = ["Premise", "Hypothesis"]
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    saved = await send(leader, "PUT", label_config_path(task_id), label)
    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["fieldOrder"] == ["2", "1"]


async def test_a_task_without_a_dataset_keeps_the_order_of_the_request(leader: Browser) -> None:
    body = payload(fieldRoles={"hypothesis": "input", "text": "input"}, **PAIR)

    created = await send_create(leader, parts=form_parts(body))

    task_id = uuid.UUID(created.json()["data"]["taskId"])

    assert (await read_detail(leader, task_id))["fieldOrder"] == ["hypothesis", "text"]


async def test_settings_stored_before_there_was_an_order(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, leader: Browser
) -> None:
    """Scenario: 沒有存過順序的舊設定 (the read); a label save does not make an order up."""
    stored = dict(stored_settings(fieldRoles={"hypothesis": "input", "text": "input"}).payload)
    del stored["field_order"]
    task = await add_task(audit_db, created_by=await add_creator(audit_db), config=stored)
    user = await user_id_of(audit_db, "leader@example.com")
    await add_membership(audit_db, task_id=task.id, user_id=user, task_role="project_leader")

    detail = await read_detail(leader, task.id)

    assert sorted(detail["fieldOrder"]) == sorted(detail["fieldRoles"]) == ["hypothesis", "text"]
    detail["config"]["outputs"][0]["config"]["allow_bypass"] = False
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    saved = await send(leader, "PUT", label_config_path(task.id), label)
    assert saved.status_code == 200, saved.text
    payloads = (await audit_db.scalars(select(TaskConfigVersion.config_payload))).all()
    assert len(payloads) == 2
    assert not any("field_order" in each for each in payloads)
