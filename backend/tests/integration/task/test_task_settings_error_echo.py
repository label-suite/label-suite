"""Task-settings errors never echo a name the caller sent (spec task-settings "一次儲存全有或全無
且過時的版本被拒"; design D8; Hard Rule 6).

A field, column or configuration key the caller made up is user content: a ``422`` names
only the declared field or container it sits in, and a ``400`` names only the
configuration container that holds the unknown key. The canary never appears in a body.
"""

import copy
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    label_config_path,
    read_detail,
    send,
)

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"


def _fields(body: dict[str, Any]) -> list[tuple[str, str]]:
    return [(e["field"], e["code"]) for e in body["errors"]]


async def _basic(browser: Browser, task_id: uuid.UUID, **changes: Any) -> httpx.Response:
    detail = await read_detail(browser, task_id)
    body = {
        "revision": detail["revision"],
        "name": detail["name"],
        "categories": detail["categories"],
        "inputType": detail["inputType"],
        "outputTypes": detail["outputTypes"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "listTitle": detail["listTitle"],
        "acknowledgeResets": False,
        **changes,
    }
    return await send(browser, "PUT", basic_info_path(task_id), body)


async def _label(browser: Browser, task_id: uuid.UUID, config: Any, **extra: Any) -> httpx.Response:
    detail = await read_detail(browser, task_id)
    body = {"revision": detail["revision"], "config": config, "configFileName": None, **extra}
    return await send(browser, "PUT", label_config_path(task_id), body)


async def test_a_422_names_no_field_or_column_the_caller_made_up(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)

    extra = await _label(leader, task_id, detail["config"], **{CANARY: 1})
    role = await _basic(leader, task_id, fieldRoles={**detail["fieldRoles"], CANARY: "bogus"})
    thread = await _basic(leader, task_id, threadFields={"column": "a", "text": "b", CANARY: "c"})

    assert _fields(assert_status(extra, 422, "VALIDATION_FAILED")) == [("", "extra_forbidden")]
    assert _fields(assert_status(role, 422, "VALIDATION_FAILED")) == [
        ("fieldRoles", "literal_error")
    ]
    assert ("threadFields", "extra_forbidden") in _fields(
        assert_status(thread, 422, "VALIDATION_FAILED")
    )
    for response in (extra, role, thread):
        assert CANARY not in response.text


async def test_a_400_names_only_the_container_of_an_unknown_configuration_key(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)
    config = copy.deepcopy(detail["config"])
    config[f"{CANARY}.pdf"] = True
    config["outputs"][0]["config"][CANARY] = True
    config["outputs"][0][CANARY] = True

    response = await _label(leader, task_id, config)

    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    assert set(_fields(body)) == {
        ("config", "unknown_key"),
        ("config.outputs.0", "unknown_key"),
        ("config.outputs.0.config", "unknown_key"),
    }
    assert CANARY not in response.text
    assert await read_detail(leader, task_id) == detail
