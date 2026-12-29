"""Reading the target and effective thresholds of a task (spec task-settings "讀取任務設定只回存著
的設定值與版本"; spec iaa-metric-registry "生效門檻有填取目標門檻沒填取預設門檻", "沒有預設門檻就
沒有生效門檻", "補登門檻或新增輸出類型只改登錄資料"; api-contract §getTaskSettingsDetail).

A replaced catalog stands for a service that started with other registered defaults. Every
save of the settings tab answers with the settings read back, so each of them has to use the
same catalog as the read.
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.agreement import (
    create_sequence_task,
    sampling_body,
    store_thresholds,
    thresholds_of,
)
from tests.support.browser import Browser
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.task_members import add_member
from tests.support.task_settings import (
    basic_info_path,
    guideline_fields,
    label_config_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    send_guideline,
)

pytestmark = pytest.mark.integration

type ServeDefaults = Callable[[Mapping[str, float | None]], None]


async def test_every_output_type_has_a_target_and_an_effective_threshold(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每個輸出類型帶目標門檻與生效門檻."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.755})

    sampling = (await read_detail(leader, task_id))["sampling"]

    assert sampling["agreementThresholds"] == [
        {
            "outputType": "entity_recognition",
            "targetThreshold": 0.755,
            "effectiveThreshold": 0.755,
            "wasReset": False,
        },
        {
            "outputType": "relation_identification",
            "targetThreshold": None,
            "effectiveThreshold": 0.75,
            "wasReset": False,
        },
        {
            "outputType": "sequence_tagging",
            "targetThreshold": None,
            "effectiveThreshold": None,
            "wasReset": False,
        },
    ]


async def test_a_new_task_has_no_target_threshold(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 剛建立的任務沒有目標門檻; the default is not stored for it either."""
    leader, task_id = await create_sequence_task(client, account_db, ["entity_recognition"])

    assert thresholds_of(await read_detail(leader, task_id)) == {"entity_recognition": (None, 0.8)}
    assert (await stored_task(account_db, task_id)).target_agreement_overrides == {}


async def test_zero_is_a_filled_in_target(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 填 0 也算有填."""
    leader, task_id = await create_sequence_task(client, account_db, ["entity_recognition"])
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.0})

    assert thresholds_of(await read_detail(leader, task_id)) == {"entity_recognition": (0, 0)}


async def test_a_default_registered_later_needs_no_change_of_the_task(
    client: httpx.AsyncClient, account_db: AsyncSession, serve_defaults: ServeDefaults
) -> None:
    """Scenario: 替還沒校準的輸出類型補登預設門檻 (the read)."""
    leader, task_id = await create_sequence_task(client, account_db)
    before = await read_detail(leader, task_id)

    serve_defaults({"sequence_tagging": 0.65})

    after = await read_detail(leader, task_id)
    assert thresholds_of(before)["sequence_tagging"] == (None, None)
    assert thresholds_of(after)["sequence_tagging"] == (None, 0.65)
    assert after["revision"] == before["revision"]


async def test_a_default_taken_away_leaves_the_stored_target_without_effect(
    client: httpx.AsyncClient, account_db: AsyncSession, serve_defaults: ServeDefaults
) -> None:
    """Scenario: 存著舊的目標門檻但預設門檻已經拿掉."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.9})

    serve_defaults({"entity_recognition": None})

    assert thresholds_of(await read_detail(leader, task_id))["entity_recognition"] == (0.9, None)
    task = await stored_task(account_db, task_id)
    assert task.target_agreement_overrides == {"entity_recognition": 0.9}


async def test_a_changed_default_reaches_only_the_task_that_filled_in_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, serve_defaults: ServeDefaults
) -> None:
    """Scenario: 預設門檻之後改了數字."""
    leader, task_id = await create_sequence_task(client, account_db, ["entity_recognition"])
    assert thresholds_of(await read_detail(leader, task_id)) == {"entity_recognition": (None, 0.8)}

    serve_defaults({"entity_recognition": 0.85})

    assert thresholds_of(await read_detail(leader, task_id)) == {"entity_recognition": (None, 0.85)}
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.9})
    assert thresholds_of(await read_detail(leader, task_id)) == {"entity_recognition": (0.9, 0.9)}


async def test_a_reviewer_reads_the_same_thresholds_as_the_leader(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 專案負責人與審核員讀到相同的欄位集合."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {"entity_recognition": 0.9})
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    read = await read_detail(reviewer, task_id)

    assert read["sampling"] == (await read_detail(leader, task_id))["sampling"]
    assert thresholds_of(read)["entity_recognition"] == (0.9, 0.9)


async def test_a_reset_mark_shows_on_its_own_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The mark of an output type that left the task is not shown, nor in ``resetSettings``."""
    leader, task_id = await create_sequence_task(client, account_db)
    marks = ["target_agreement_overrides.entity_recognition", "target_agreement_overrides.gone"]
    await store_thresholds(account_db, task_id, {}, marks)

    data = await read_detail(leader, task_id)

    reset = {t["outputType"]: t["wasReset"] for t in data["sampling"]["agreementThresholds"]}
    assert reset == {
        "entity_recognition": True,
        "relation_identification": False,
        "sequence_tagging": False,
    }
    assert data["resetSettings"] == []


async def _basic_info(leader: Browser, task_id: uuid.UUID, detail: Any) -> httpx.Response:
    names = (
        "revision",
        "categories",
        "inputType",
        "outputTypes",
        "fieldRoles",
        "threadFields",
        "listTitle",
    )
    body = {name: detail[name] for name in names}
    body |= {"name": "Renamed", "acknowledgeResets": False}
    return await send(leader, "PUT", basic_info_path(task_id), body)


async def _label_config(leader: Browser, task_id: uuid.UUID, detail: Any) -> httpx.Response:
    detail["config"]["outputs"][0]["config"]["entities"][0]["name"] = "Renamed"
    body = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    return await send(leader, "PUT", label_config_path(task_id), body)


async def _guideline(leader: Browser, task_id: uuid.UUID, detail: Any) -> httpx.Response:
    return await send_guideline(
        leader, task_id, guideline_fields(detail, annotatorGuidelineText="Renamed")
    )


async def _sampling(leader: Browser, task_id: uuid.UUID, detail: Any) -> httpx.Response:
    return await send(
        leader, "PUT", sampling_path(task_id), sampling_body(detail, samplingValue=20)
    )


@pytest.mark.parametrize("save", [_basic_info, _label_config, _guideline, _sampling])
async def test_every_save_answers_with_the_defaults_the_service_runs_with(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    serve_defaults: ServeDefaults,
    save: Callable[[Browser, uuid.UUID, Any], Awaitable[httpx.Response]],
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)
    serve_defaults({"sequence_tagging": 0.65})
    before = await read_detail(leader, task_id)

    response = await save(leader, task_id, before)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["revision"] != before["revision"]
    assert thresholds_of(data)["sequence_tagging"] == (None, 0.65)


async def test_the_roster_save_answers_with_the_defaults_the_service_runs_with(
    client: httpx.AsyncClient, account_db: AsyncSession, serve_defaults: ServeDefaults
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)
    reviewer = await add_member(account_db, task_id, "Ann", "reviewer")
    serve_defaults({"sequence_tagging": 0.65})
    body = {
        "revision": (await read_detail(leader, task_id))["revision"],
        "reviewers": [{"membershipId": str(reviewer.id), "arbiter": False}],
    }

    response = await send(leader, "PUT", roster_path(task_id), body)

    assert response.status_code == 200, response.text
    assert thresholds_of(response.json()["data"])["sequence_tagging"] == (None, 0.65)
