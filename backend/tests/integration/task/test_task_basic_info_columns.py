"""The columns of the imported files when a draft's basic info is saved without changing them.

Spec task-settings "儲存基本資料一次寫入整個區塊並依新選擇調整標記設定",
"儲存對話串對應時核對子欄位" and "讀取任務設定只回存著的設定值與版本"; api-contract
§updateTaskBasicInfo. Every column that is public in all files can get a role; one that is not
public and one that does not exist are one answer (Hard Rule 6).
"""

import asyncio
import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import add_draft_without_dataset, add_membership
from tests.support.agreement import sampling_body
from tests.support.bound_dataset import bind_dataset
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.task_create import config_for
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import add_creator, sign_in, stored_task, user_id_of
from tests.support.task_settings import (
    basic_info_path,
    guideline_fields,
    impact_path,
    label_config_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    send_guideline,
    version_count,
)

pytestmark = pytest.mark.integration

PAIR = {"inputType": "item_pair", "config": config_for("item_pair", ["single_label"])}
TURNS = {"column": "turns", "text": "text", "speaker": None, "turnId": None, "replyTo": None}
type Found = list[tuple[str, str]]


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _old_draft(db: AsyncSession) -> Task:
    return await add_draft_without_dataset(db, await user_id_of(db, "leader@example.com"))


async def _task(leader: Browser, files: Sequence[SourceFile], **fields: Any) -> uuid.UUID:
    response = await send_dataset(leader, files, **fields)
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


def _draft(detail: dict[str, Any], **changes: Any) -> dict[str, Any]:
    names = ("revision", "name", "categories", "inputType", "outputTypes", "fieldRoles")
    return {name: detail[name] for name in (*names, "listTitle", "threadFields")} | changes


async def _save(browser: Browser, task_id: uuid.UUID, **changes: Any) -> httpx.Response:
    body = _draft(await read_detail(browser, task_id), **changes)
    return await send(browser, "PUT", basic_info_path(task_id), {**body, "acknowledgeResets": True})


async def _impact(browser: Browser, task_id: uuid.UUID, **changes: Any) -> httpx.Response:
    body = _draft(await read_detail(browser, task_id), **changes)
    return await send(browser, "POST", impact_path(task_id), body)


def _problems(response: httpx.Response) -> Found:
    body = response.json()
    assert (response.status_code, body["code"]) == (400, "TASK_SETTINGS_INVALID"), response.text
    return [(item["field"], item["code"]) for item in body["errors"]]


def _noted(rows: int = 3, empty: Sequence[int] = ()) -> SourceFile:
    """Return a file with a public ``note`` that is missing in the ``empty`` rows."""
    records = [
        {"text": f"t {row}", "note": None if row in empty else f"n {row}", "label": "CANARY"}
        for row in range(1, rows + 1)
    ]
    return source_file(records, public=["text", "note"], answer=["label"])


# --- a column without a role gets one -------------------------------------------------


async def test_a_public_column_without_a_role_can_be_the_input(leader: Browser) -> None:
    """Scenario: 沒有用途的可公開欄位可以改回輸入."""
    task_id = await _task(leader, [_noted()])

    response = await _save(leader, task_id, fieldRoles={"note": "input", "text": "unused"})

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["fieldRoles"], data["fieldOrder"]) == ({"note": "input"}, ["note"])
    assert await read_detail(leader, task_id) == data


async def test_other_input_columns_take_the_item_names_along(leader: Browser) -> None:
    rows = [{"a": "x", "b": "y", "c": "z"}] * 3
    roles = {"a": "input", "b": "input", "c": "unused"}
    task_id = await _task(
        leader, [source_file(rows, public=["a", "b", "c"])], fieldRoles=roles, **PAIR
    )
    names = (await read_detail(leader, task_id))["config"]["item_names"]

    same = await _save(leader, task_id, name="Renamed", fieldRoles={"b": "input", "a": "input"})
    evidence = await _save(leader, task_id, fieldRoles={**roles, "c": "evidence"})
    other = await _save(leader, task_id, fieldRoles={"a": "input", "c": "input"})

    assert names == ["Sentence A", "Sentence B"]
    assert same.json()["data"]["config"]["item_names"] == names
    assert evidence.json()["data"]["config"]["item_names"] == names
    assert other.json()["data"]["config"]["item_names"] == ["", ""]


async def test_a_new_input_needs_a_value_in_every_record(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 新的輸入欄位有缺值; the platform looks at all records, not only at the first."""
    task_id = await _task(leader, [_noted(900, empty=[900])])
    before = await read_detail(leader, task_id)
    roles = {"text": "evidence", "note": "input"}

    refused = await _save(leader, task_id, fieldRoles=roles)

    assert _problems(refused) == [
        ("fieldRoles.1", "missing_value"),
        ("dataset.files.1.records.900", "missing_value"),
    ]
    assert await read_detail(leader, task_id) == before
    assert await version_count(audit_db, task_id) == 1
    # The impact check does not look at the records, and an output needs no value.
    assert (await _impact(leader, task_id, fieldRoles=roles)).status_code == 200
    output = await _save(leader, task_id, fieldRoles={"text": "input", "note": "output"})
    assert output.status_code == 200, output.text


async def test_a_column_that_had_a_role_is_not_looked_at_again(
    leader: Browser, app: FastAPI
) -> None:
    roles = {"text": "input", "note": "evidence"}
    task_id = await _task(leader, [_noted()], fieldRoles=roles)

    with sent_statements(app.state.engine.sync_engine) as sent:
        saved = await _save(leader, task_id, fieldRoles={"note": "input", "text": "evidence"})

    assert saved.status_code == 200, saved.text
    assert not any("public_payload" in statement for statement in sent)


async def test_a_save_that_looks_at_the_records_waits_for_a_place(
    leader: Browser, app: FastAPI
) -> None:
    """While it waits it holds no connection; any other save does not wait at all."""
    task_id = await _task(leader, [_noted()])
    scans = app.state.dataset_scan_limiter
    holders = [object() for _ in range(int(scans.total_tokens))]
    for holder in holders:
        await scans.acquire_on_behalf_of(holder)
    try:
        assert (await _save(leader, task_id, name="Renamed")).status_code == 200
        lent = app.state.engine.pool.checkedout()
        roles = {"text": "evidence", "note": "input"}
        waiting = asyncio.create_task(_save(leader, task_id, fieldRoles=roles))
        async with asyncio.timeout(30):
            while scans.statistics().tasks_waiting == 0:  # noqa: ASYNC110 - no event to await
                await asyncio.sleep(0.01)
        assert not waiting.done()
        assert app.state.engine.pool.checkedout() == lent
    finally:
        for holder in holders:
            scans.release_on_behalf_of(holder)
    assert (await waiting).status_code == 200


# --- one answer for a protected column and for none -----------------------------------


def _place(name: str, place: str) -> dict[str, Any]:
    if place == "listTitle":
        return {"listTitle": name}
    if place == "threadFields":
        return {"threadFields": {**TURNS, "column": name}}
    return {"fieldRoles": {"text": "input", name: "evidence"}}


@pytest.mark.parametrize("place", ["fieldRoles.1", "listTitle", "threadFields"])
async def test_a_protected_column_and_none_are_refused_alike(
    leader: Browser, audit_client: httpx.AsyncClient, audit_db: AsyncSession, place: str
) -> None:
    """Scenarios: 不存在與受保護的欄位得到同一個答案; 欄位不在可公開的範圍."""
    task_id = await _task(leader, [_noted()])
    user = await user_id_of(audit_db, "leader@example.com")
    before = await read_detail(leader, task_id)
    field = "threadFields.column" if place == "threadFields" else place
    answers = []
    for as_annotator in (False, True):
        if as_annotator:
            await add_membership(audit_db, task_id=task_id, user_id=user, task_role="annotator")
        for call in (_save, _impact):
            for name in ("label", "ghost"):
                response = await call(leader, task_id, **_place(name, place))
                assert _problems(response) == [(field, "not_a_column")]
                assert name not in response.text and "CANARY" not in response.text
                answers.append(response.json()["errors"])

    assert all(answer == answers[0] for answer in answers)
    assert await read_detail(leader, task_id) == before


async def test_the_id_as_the_list_title_has_to_be_public(leader: Browser) -> None:
    """``id`` may be the list title without a role; here it is protected, then not there."""
    rows = [{"id": n, "text": "t"} for n in (1, 2)]
    public = await _task(leader, [source_file(rows, public=["id", "text"])])
    hidden = await _task(leader, [source_file(rows, public=["text"], other=["id"])])
    none = await _task(leader, [source_file([{"text": "t"}] * 2, public=["text"])])

    assert (await _save(leader, public, listTitle="id")).status_code == 200
    answers = [await _save(leader, task_id, listTitle="id") for task_id in (hidden, none)]
    assert [_problems(answer) for answer in answers] == [[("listTitle", "not_a_column")]] * 2


# --- the fields inside a conversation -------------------------------------------------


async def test_a_changed_conversation_needs_its_fields(leader: Browser) -> None:
    """Scenario: 對話串的子欄位要真的有."""
    rows = [{"turns": [{"text": "a", "turn_id": 1}, {"text": "b", "turn_id": 2}]}] * 2
    fields = {**TURNS, "turnId": "turn_id"}
    task_id = await _task(
        leader,
        [source_file(rows, public=["turns"])],
        fieldRoles={"turns": "input"},
        threadFields=fields,
    )
    before = await read_detail(leader, task_id)

    refused = await _save(leader, task_id, threadFields={**fields, "speaker": "speaker"})

    assert _problems(refused) == [("threadFields.speaker", "not_a_column")]
    assert await read_detail(leader, task_id) == before
    unasked = await _impact(leader, task_id, threadFields={**fields, "speaker": "speaker"})
    assert unasked.status_code == 200, unasked.text
    saved = await _save(leader, task_id, threadFields=TURNS)
    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["threadFields"] == TURNS


# --- the order ------------------------------------------------------------------------


async def test_the_order_stays_the_one_of_the_files(leader: Browser) -> None:
    """Scenario: 儲存後順序仍照資料集 (the first two saves)."""
    rows = [{"2": "a", "1": "b", "note": "c"}] * 2
    swapped = {"1": "input", "2": "input"}
    task_id = await _task(
        leader, [source_file(rows, public=["2", "1", "note"])], fieldRoles=swapped, **PAIR
    )

    basic = await _save(leader, task_id, name="Renamed", fieldRoles={"1": "input", "2": "input"})
    detail = await read_detail(leader, task_id)
    detail["config"]["item_names"] = ["Premise", "Hypothesis"]
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    saved = await send(leader, "PUT", label_config_path(task_id), label)

    assert basic.json()["data"]["fieldOrder"] == saved.json()["data"]["fieldOrder"] == ["2", "1"]
    more = await _save(leader, task_id, fieldRoles={"note": "evidence", **swapped})
    assert more.json()["data"]["fieldOrder"] == ["2", "1", "note"]


async def test_old_settings_get_the_order_of_the_files(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有存過順序的舊設定 (the save); it adds a version, though nothing was changed."""
    task = await _old_draft(audit_db)
    rows = [{"text": "a", "label": "b"}] * 2
    await bind_dataset(audit_db, task.id, files=[source_file(rows, public=["text", "label"])])

    saved = await _save(leader, task.id)

    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["fieldOrder"] == ["text", "label"]
    assert await version_count(audit_db, task.id) == 2


# --- a draft without a dataset --------------------------------------------------------


async def test_a_draft_without_a_dataset_needs_one_first(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 繞過畫面送出沒有檔案的儲存 (the save of the name alone)."""
    task = await _old_draft(audit_db)
    before = await read_detail(leader, task.id)

    for response in (
        await _save(leader, task.id, name="Renamed"),
        await _impact(leader, task.id, name="Renamed"),
    ):
        assert _problems(response) == [("dataset", "dataset_required")]
    assert await read_detail(leader, task.id) == before
    assert (await stored_task(audit_db, task.id)).dataset_version_id is None


async def test_its_other_four_sections_are_saved_as_before(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 其他四個區塊照常能存."""
    task = await _old_draft(audit_db)
    reviewer = await add_membership(
        audit_db, task_id=task.id, user_id=await add_creator(audit_db), task_role="reviewer"
    )
    guideline = guideline_fields(await read_detail(leader, task.id), annotatorGuidelineText="New.")
    answers = [await send_guideline(leader, task.id, guideline)]
    sampling = sampling_body(await read_detail(leader, task.id), samplingValue=7)
    answers.append(await send(leader, "PUT", sampling_path(task.id), sampling))
    chosen = [{"membershipId": str(reviewer.id), "arbiter": False}]
    roster = {"revision": answers[-1].json()["data"]["revision"], "reviewers": chosen}
    answers.append(await send(leader, "PUT", roster_path(task.id), roster))
    detail = await read_detail(leader, task.id)
    detail["config"]["outputs"][0]["config"]["allow_bypass"] = False
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    answers.append(await send(leader, "PUT", label_config_path(task.id), label))

    assert [answer.status_code for answer in answers] == [200] * 4, answers[-1].text
    after = await read_detail(leader, task.id)
    assert (after["sampling"]["samplingValue"], after["totalItemCount"]) == (7, None)
