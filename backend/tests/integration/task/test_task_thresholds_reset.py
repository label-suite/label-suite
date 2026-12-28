"""Changing the task type clears the target thresholds (spec task-settings "改任務類型時目標門檻
全部清空", "基本資料重設的目標門檻標到下一次儲存抽樣設定"; api-contract §createTaskBasicInfoImpact,
§updateTaskBasicInfo).

Only a change of the three choices touches a target threshold. The impact check lists the
ones whose value in force changes; the save clears all of them, listed or not, and marks
the listed ones until the sampling section is saved. A name-only save and a label settings
save write the same row, so both have to hand the stored thresholds on.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.agreement import (
    create_sequence_task,
    sampling_body,
    save_thresholds,
    store_thresholds,
    thresholds_of,
)
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import config_for
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    impact_path,
    label_config_path,
    read_detail,
    sampling_path,
    send,
    set_sampling,
)

pytestmark = pytest.mark.integration

ENTITY, RELATION, NOT_CALIBRATED = (
    "entity_recognition",
    "relation_identification",
    "sequence_tagging",
)
WIDER = {
    "categories": ["sequence", "generation"],
    "outputTypes": [ENTITY, RELATION, "free_text"],
}


def _draft(detail: dict[str, Any], **changes: Any) -> dict[str, Any]:
    names = ("revision", "name", "categories", "inputType", "outputTypes", "fieldRoles")
    return {name: detail[name] for name in (*names, "listTitle", "threadFields")} | changes


async def _task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    overrides: dict[str, float],
    marks: tuple[str, ...] = (),
) -> tuple[Browser, uuid.UUID]:
    """Create a task with two calibrated types whose sample is the one its category suggests."""
    leader, task_id = await create_sequence_task(client, db, [ENTITY, RELATION])
    await set_sampling(db, task_id, 15)
    await store_thresholds(db, task_id, overrides, marks)
    return leader, task_id


async def _resets(browser: Browser, task_id: uuid.UUID, **changes: Any) -> list[dict[str, Any]]:
    body = _draft(await read_detail(browser, task_id), **changes)
    response = await send(browser, "POST", impact_path(task_id), body)
    assert response.status_code == 200, response.text
    resets: list[dict[str, Any]] = response.json()["data"]["resets"]
    return resets


async def _save(
    browser: Browser, task_id: uuid.UUID, *, acknowledge: bool, **changes: Any
) -> httpx.Response:
    body = _draft(await read_detail(browser, task_id), **changes)
    body["acknowledgeResets"] = acknowledge
    return await send(browser, "PUT", basic_info_path(task_id), body)


def _marked(data: dict[str, Any]) -> set[str]:
    return {t["outputType"] for t in data["sampling"]["agreementThresholds"] if t["wasReset"]}


def _reset(output_type: str, current: float, after: float) -> dict[str, Any]:
    return {
        "setting": "agreementThreshold",
        "outputType": output_type,
        "current": current,
        "after": after,
    }


async def test_a_label_settings_save_keeps_the_thresholds_and_the_marks(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只儲存標記設定時，目標門檻與重設標示都不變."""
    mark = f"target_agreement_overrides.{RELATION}"
    leader, task_id = await _task(client, account_db, {ENTITY: 0.9}, (mark,))
    detail = await read_detail(leader, task_id)
    detail["config"]["outputs"][0]["config"]["entities"][0]["name"] = "Renamed"
    body = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}

    response = await send(leader, "PUT", label_config_path(task_id), body)

    assert response.status_code == 200, response.text
    read = await read_detail(leader, task_id)
    assert read["revision"] != detail["revision"]
    assert read["sampling"] == detail["sampling"] == response.json()["data"]["sampling"]
    assert thresholds_of(read) == {ENTITY: (0.9, 0.9), RELATION: (None, 0.75)}
    assert _marked(read) == {RELATION}
    task = await stored_task(account_db, task_id)
    assert (task.target_agreement_overrides, task.reset_setting_keys) == ({ENTITY: 0.9}, [mark])


async def test_a_name_change_alone_keeps_the_thresholds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只改名稱時目標門檻不變."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.9})

    assert await _resets(leader, task_id, name="Renamed") == []
    response = await _save(leader, task_id, acknowledge=False, name="Renamed")

    assert response.status_code == 200, response.text
    assert response.json()["data"]["name"] == "Renamed"
    assert thresholds_of(await read_detail(leader, task_id))[ENTITY] == (0.9, 0.9)


async def test_the_impact_check_lists_the_thresholds_that_change(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 試算列出會變的目標門檻."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.798, RELATION: 0.9})
    before = await read_detail(leader, task_id)

    resets = await _resets(leader, task_id, **WIDER)

    assert resets == [
        {"setting": "samplingValue", "current": 15, "after": 18},
        _reset(ENTITY, 0.798, 0.8),
        _reset(RELATION, 0.9, 0.75),
    ]
    assert await read_detail(leader, task_id) == before


async def test_a_dropped_output_type_comes_back_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 被取消的輸出類型清掉但不列出; its mark leaves with it."""
    mark = f"target_agreement_overrides.{RELATION}"
    leader, task_id = await _task(client, account_db, {ENTITY: 0.798, RELATION: 0.9}, (mark,))

    assert await _resets(leader, task_id, outputTypes=[ENTITY]) == [_reset(ENTITY, 0.798, 0.8)]
    dropped = await _save(leader, task_id, acknowledge=True, outputTypes=[ENTITY])
    assert dropped.status_code == 200, dropped.text
    task = await stored_task(account_db, task_id)
    assert task.reset_setting_keys == [f"target_agreement_overrides.{ENTITY}"]
    added = await _save(leader, task_id, acknowledge=False, outputTypes=[ENTITY, RELATION])

    assert added.status_code == 200, added.text
    read = await read_detail(leader, task_id)
    assert thresholds_of(read) == {ENTITY: (None, 0.8), RELATION: (None, 0.75)}
    assert _marked(read) == {ENTITY}


async def test_a_target_equal_to_the_default_is_cleared_without_asking(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 填的值等於預設門檻時清掉但不列出."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.8})
    changes = {"outputTypes": [ENTITY, RELATION, NOT_CALIBRATED]}

    assert await _resets(leader, task_id, **changes) == []
    response = await _save(leader, task_id, acknowledge=False, **changes)

    assert response.status_code == 200, response.text
    read = await read_detail(leader, task_id)
    assert thresholds_of(read)[ENTITY] == (None, 0.8)
    assert _marked(read) == set()
    assert (await stored_task(account_db, task_id)).target_agreement_overrides == {}


async def test_a_new_input_type_alone_clears_the_thresholds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只改輸入類型也清空."""
    leader, task_id = await create_task(
        client,
        account_db,
        categories=["sequence"],
        outputTypes=[ENTITY, RELATION],
        config=config_for("single_item", [ENTITY, RELATION]),
        fieldRoles={"text": "input", "title": "evidence", "label": "output"},
    )
    await store_thresholds(account_db, task_id, {ENTITY: 0.9, RELATION: 0.6})
    roles = {"text": "input", "title": "input", "label": "output"}

    response = await _save(
        leader, task_id, acknowledge=True, inputType="item_pair", fieldRoles=roles
    )

    assert response.status_code == 200, response.text
    read = await read_detail(leader, task_id)
    assert thresholds_of(read) == {ENTITY: (None, 0.8), RELATION: (None, 0.75)}
    assert _marked(read) == {ENTITY, RELATION}


async def test_an_unconfirmed_save_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有確認時目標門檻不變; a threshold alone is enough to ask."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.9})
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, acknowledge=False, outputTypes=[ENTITY])

    assert_error(response, 409, "TASK_SETTINGS_RESET_UNCONFIRMED")
    assert await read_detail(leader, task_id) == before


async def test_an_old_tab_cannot_bring_the_cleared_thresholds_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 清空之後舊畫面存不回去."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.9})
    old_tab = sampling_body(await read_detail(leader, task_id))
    saved = await _save(leader, task_id, acknowledge=True, outputTypes=[ENTITY])
    assert saved.status_code == 200, saved.text

    response = await send(leader, "PUT", sampling_path(task_id), old_tab)

    assert_error(response, 409, "TASK_SETTINGS_CONFLICT")
    assert thresholds_of(await read_detail(leader, task_id)) == {ENTITY: (None, 0.8)}


async def test_a_listed_threshold_is_marked_until_the_sampling_is_saved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 重設之後標在各自的輸出類型; 儲存抽樣設定後門檻的標示消失 (the reads)."""
    leader, task_id = await _task(client, account_db, {ENTITY: 0.9})
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    saved = await _save(leader, task_id, acknowledge=True, **WIDER)

    assert saved.status_code == 200, saved.text
    for read in (saved.json()["data"], await read_detail(reviewer, task_id)):
        assert _marked(read) == {ENTITY}
        assert read["resetSettings"] == ["samplingValue"]
    refused = await save_thresholds(leader, task_id, (ENTITY, 2))
    assert refused.status_code == 400, refused.text
    assert _marked(await read_detail(leader, task_id)) == {ENTITY}
    kept = await send(
        leader, "PUT", sampling_path(task_id), sampling_body(await read_detail(leader, task_id))
    )
    assert kept.status_code == 200, kept.text
    read = await read_detail(leader, task_id)
    assert (_marked(read), read["resetSettings"]) == (set(), [])
