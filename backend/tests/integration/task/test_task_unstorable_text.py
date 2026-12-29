"""Text the database cannot hold is refused at its place, not with a server fault (spec
dataset-version "兩種部署方式的結果相同"; AGENTS Hard Rule 9).

PostgreSQL stores no ``U+0000`` in ``jsonb``, ``text`` or ``varchar`` and SQLite would take
it, so every text a task stores is checked before the write, and both answer the same. A lone
surrogate cannot arrive at all: the JSON parser refuses it. A column that has such a name and
that the task does not use is imported as it is.
"""

import copy
import json
import uuid
from collections.abc import Iterator, Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_create import config_for, payload, row_counts, send_create
from tests.support.task_create_dataset import dataset_fields, dataset_parts, send_dataset
from tests.support.task_list import sign_in
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    guideline_fields,
    impact_path,
    label_config_path,
    read_detail,
    send,
    send_guideline,
)

pytestmark = pytest.mark.integration

NUL = "CANARY\x00name"
SURROGATE = "CANARY\ud800name"
THREAD = {"column": "text", "text": "t", "speaker": "s", "turnId": "i", "replyTo": "r"}
CATEGORIES = {
    "single_label": "classification",
    "multi_label": "classification",
    "free_text": "generation",
    "entity_recognition": "sequence",
    "relation_identification": "sequence",
}
CHOICES = {"categories", "inputType", "outputTypes", "input_type", "type", "color", "snap_unit"}
"""Keys whose value is one of a list, so another value is refused for that."""

Spot = tuple[str | int, ...]


def _texts(value: Any, path: Spot = ()) -> Iterator[Spot]:
    """Yield the path of every free text in ``value``."""
    if isinstance(value, str):
        if not CHOICES & set(path) and path[-1:] != ("source_output",):
            yield path
    elif isinstance(value, dict | list):
        items = value.items() if isinstance(value, dict) else enumerate(value)
        for step, child in items:
            yield from _texts(child, (*path, step))


def _objects(value: Any, path: Spot = ()) -> Iterator[Spot]:
    """Yield the path of every object in ``value``, itself included."""
    if isinstance(value, dict):
        yield path
    if isinstance(value, dict | list):
        for step, child in value.items() if isinstance(value, dict) else enumerate(value):
            yield from _objects(child, (*path, step))


def _with(value: Any, path: Spot, text: Any) -> Any:
    changed = copy.deepcopy(value)
    holder = changed
    for step in path[:-1]:
        holder = holder[step]
    holder[path[-1]] = text
    return changed


def _create(outputs: Sequence[str], *, pair: bool = False) -> dict[str, Any]:
    """Return a create request that uses every text it can."""
    roles = {"a": "input", "b": "input"} if pair else {"text": "input"}
    kind = "item_pair" if pair else "single_item"
    return payload(
        inputType=kind,
        categories=sorted({CATEGORIES[key] for key in outputs}),
        outputTypes=list(outputs),
        config=config_for(kind, outputs),
        fieldRoles=roles,
        listTitle="a" if pair else "text",
        threadFields=None if pair else THREAD,
        rowSource=["data"],
    )


REQUESTS = {
    "one label": _create(["single_label"]),
    "label tree": _create(["multi_label"]),
    "item pair": _create(["single_label"], pair=True),
    "free text": _create(["free_text"]),
    "spans": _create(["entity_recognition", "relation_identification"]),
}


def _problems(response: httpx.Response) -> list[tuple[str, str]]:
    body = assert_status(response, 422, "VALIDATION_FAILED")
    assert "CANARY" not in response.text
    return [(error["field"], error["code"]) for error in body["errors"]]


def _place(path: Spot) -> str:
    """Return how a problem names ``path``: a key inside the configuration is never named."""
    return "config" if path[0] == "config" else ".".join(str(step) for step in path)


# --- 建立任務 ---------------------------------------------------------------------------


@pytest.mark.parametrize("name", REQUESTS)
async def test_a_creation_names_every_text_that_cannot_be_stored(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, name: str
) -> None:
    request = REQUESTS[name]
    member = await sign_in(audit_client, audit_db, "a@example.com")
    assert (await send_create(member, request)).status_code == 201
    before = await row_counts(audit_db)

    for path in _texts({key: value for key, value in request.items() if key != "fieldRoles"}):
        response = await send_create(member, _with(request, path, NUL))

        assert _problems(response) == [(f"payload.{_place(path)}", "invalid_characters")], path
    assert await row_counts(audit_db) == before


@pytest.mark.parametrize("name", REQUESTS)
async def test_a_creation_refuses_a_key_that_cannot_be_stored(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, name: str
) -> None:
    """The rules accept an additional key inside the configuration, so it would be stored."""
    request = REQUESTS[name]
    member = await sign_in(audit_client, audit_db, "a@example.com")

    for path in _objects(request["config"]):
        response = await send_create(member, _with(request, ("config", *path, NUL), 1))

        assert _problems(response) == [("payload.config", "invalid_characters")], path


@pytest.mark.parametrize("sent", ["old form", "with its dataset"])
async def test_a_used_column_that_cannot_be_stored_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, sent: str
) -> None:
    member = await sign_in(audit_client, audit_db, "a@example.com")
    roles = {"unused one": "unused", "text": "evidence", NUL: "input"}
    file = source_file(
        [{"text": "a", "unused one": "", NUL: "b"}] * 2, public=["text", "unused one", NUL]
    )
    if sent == "old form":
        response = await send_create(member, payload(fieldRoles=roles))
    else:
        response = await send_dataset(member, [file], fieldRoles=roles)

    assert _problems(response) == [("payload.fieldRoles.2", "invalid_characters")]


@pytest.mark.parametrize("source", [[NUL], ["data", NUL]])
async def test_a_record_source_that_cannot_be_stored_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: list[str]
) -> None:
    member = await sign_in(audit_client, audit_db, "a@example.com")
    file = source_file([{"text": "a"}] * 2, public=["text"])

    response = await send_dataset(member, [file], rowSource=source)

    assert _problems(response) == [(f"payload.rowSource.{len(source) - 1}", "invalid_characters")]


async def test_a_column_that_is_not_used_keeps_its_name(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    member = await sign_in(audit_client, audit_db, "a@example.com")
    file = source_file([{"text": "a", NUL: "b"}] * 2, public=["text", NUL])

    response = await send_dataset(member, [file], fieldRoles={"text": "input", NUL: "unused"})

    assert response.status_code == 201, response.text


async def test_a_lone_surrogate_never_gets_past_the_parser(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    member = await sign_in(audit_client, audit_db, "a@example.com")
    file = source_file(json.dumps([{"text": "a", SURROGATE: "b"}] * 2).encode(), public=["text"])
    body = payload(fieldRoles={SURROGATE: "input"}, dataset=dataset_fields([file]))

    response = await send_create(member, body, dataset_parts([file]))

    assert_error(response, 422, "VALIDATION_FAILED")
    assert "CANARY" not in response.text


# --- 設定分頁 ---------------------------------------------------------------------------


async def _saved(browser: Browser, task_id: uuid.UUID, path: str, body: dict[str, Any]) -> Any:
    revision = (await read_detail(browser, task_id))["revision"]
    method = "POST" if path == impact_path(task_id) else "PUT"
    return await send(browser, method, path, {**body, "revision": revision})


async def test_the_settings_sections_refuse_the_same_texts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)
    kept = ("name", "categories", "inputType", "outputTypes", "fieldRoles")
    info = {
        **{key: detail[key] for key in kept},
        "listTitle": detail["listTitle"],
        "threadFields": THREAD,
    }
    sections = (
        (basic_info_path(task_id), {**info, "acknowledgeResets": False}),
        (impact_path(task_id), info),
        (label_config_path(task_id), {"config": detail["config"], "configFileName": None}),
    )

    for path, body in sections:
        for spot in _texts({key: value for key, value in body.items() if key != "fieldRoles"}):
            response = await _saved(leader, task_id, path, _with(body, spot, NUL))

            assert _problems(response) == [(_place(spot), "invalid_characters")], spot
    for spot in _objects(detail["config"]):
        body = {"config": _with(detail["config"], (*spot, NUL), 1), "configFileName": None}
        response = await _saved(leader, task_id, label_config_path(task_id), body)
        assert _problems(response) == [("config", "invalid_characters")], spot
    for key in ("annotatorGuidelineText", "reviewerGuidelineText"):
        fields = guideline_fields(detail, **{key: NUL})
        response = await send_guideline(leader, task_id, fields)
        assert _problems(response) == [(f"payload.{key}", "invalid_characters")]
    assert await read_detail(leader, task_id) == detail
