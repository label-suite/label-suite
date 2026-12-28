"""Saving the target thresholds with the sampling section (spec task-settings "儲存目標門檻時逐項
檢查"; spec iaa-metric-registry "補登門檻或新增輸出類型只改登錄資料"; api-contract
§updateTaskSampling).

The list replaces every target threshold. A problem names the position in the list that was
sent, never the output type or the number, and nothing at all is written.
"""

import json
import uuid
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.agreement import (
    create_sequence_task,
    sampling_body,
    save_thresholds,
    store_thresholds,
    threshold_entry,
    thresholds_of,
)
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.random_text import without_random
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task
from tests.support.task_settings import read_detail, sampling_path, send

pytestmark = pytest.mark.integration

ENTITY, RELATION, NOT_CALIBRATED = (
    "entity_recognition",
    "relation_identification",
    "sequence_tagging",
)

type ServeDefaults = Callable[[Mapping[str, float | None]], None]


def _problems(response: httpx.Response) -> list[tuple[str, str]]:
    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    return [(e["field"], e["code"]) for e in body["errors"]]


async def _saved(browser: Browser, task_id: uuid.UUID, response: httpx.Response) -> dict[str, Any]:
    """Assert the save succeeded, that a fresh read agrees, and return that read."""
    assert response.status_code == 200, response.text
    read = await read_detail(browser, task_id)
    assert response.json()["data"] == read
    return read


async def test_an_output_type_that_takes_no_threshold_refuses_the_whole_save(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S127] 門檻填到不允許的輸出類型會整筆拒絕."""
    leader, task_id = await create_sequence_task(client, account_db, [ENTITY, NOT_CALIBRATED])
    await store_thresholds(account_db, task_id, {ENTITY: 0.9})
    before = await read_detail(leader, task_id)

    response = await save_thresholds(
        leader, task_id, (ENTITY, 0.85), (NOT_CALIBRATED, 0.8), ("single_label", 0.8)
    )

    assert _problems(response) == [
        ("agreementThresholds.1.outputType", "threshold_not_allowed"),
        ("agreementThresholds.2.outputType", "threshold_not_allowed"),
    ]
    assert NOT_CALIBRATED not in response.text
    assert "single_label" not in response.text
    assert await read_detail(leader, task_id) == before
    assert thresholds_of(before)[ENTITY] == (0.9, 0.9)


async def test_every_problem_is_listed_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一次列出全部問題."""
    leader, task_id = await create_sequence_task(client, account_db, [ENTITY, RELATION])
    before = await read_detail(leader, task_id)

    response = await save_thresholds(
        leader, task_id, (ENTITY, -0.5), (RELATION, 2), (RELATION, 0.8), samplingValue=0
    )

    assert _problems(response) == [
        ("samplingValue", "out_of_range"),
        ("agreementThresholds.0.targetThreshold", "threshold_out_of_range"),
        ("agreementThresholds.1.targetThreshold", "threshold_out_of_range"),
        ("agreementThresholds.2.outputType", "duplicate"),
    ]
    messages = [e["message"] for e in response.json()["errors"]]
    assert messages[1:] == [
        "Must be between 0 and 1",
        "Must be between 0 and 1",
        "Is chosen more than once",
    ]
    assert await read_detail(leader, task_id) == before


async def test_a_position_counts_the_list_that_was_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The first output type is left empty, so the second one is position 0."""
    leader, task_id = await create_sequence_task(client, account_db)

    response = await save_thresholds(leader, task_id, (RELATION, 1.5))

    assert _problems(response) == [
        ("agreementThresholds.0.targetThreshold", "threshold_out_of_range")
    ]
    assert "1.5" not in without_random(response.text)
    assert RELATION not in response.text


async def test_a_valid_sample_is_not_stored_with_a_bad_threshold(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一次儲存是全有或全無 (the threshold half of S91)."""
    leader, task_id = await create_sequence_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await save_thresholds(leader, task_id, (ENTITY, 1.5), samplingValue=20)

    assert _problems(response) == [
        ("agreementThresholds.0.targetThreshold", "threshold_out_of_range")
    ]
    assert await read_detail(leader, task_id) == before
    assert before["sampling"]["samplingValue"] == 12


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", "1e999"])
async def test_a_number_that_is_not_finite_is_never_stored(
    client: httpx.AsyncClient, account_db: AsyncSession, literal: str
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)
    before = await read_detail(leader, task_id)
    body = sampling_body(before, agreementThresholds=[threshold_entry(ENTITY, 0.123)])
    content = json.dumps(body).replace("0.123", literal)

    response = await leader.request(
        "PUT",
        sampling_path(task_id),
        csrf=True,
        content=content,
        headers={"Content-Type": "application/json"},
    )

    assert _problems(response) == [
        ("agreementThresholds.0.targetThreshold", "threshold_out_of_range")
    ]
    assert await read_detail(leader, task_id) == before


async def test_a_value_is_stored_as_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 照填的值存不進位."""
    leader, task_id = await create_sequence_task(client, account_db)

    for value in (0, 1, 0.755, 0.0000001):
        response = await save_thresholds(leader, task_id, (ENTITY, value))
        read = await _saved(leader, task_id, response)
        assert thresholds_of(read)[ENTITY] == (value, value)
        task = await stored_task(account_db, task_id)
        assert task.target_agreement_overrides == {ENTITY: value}


async def test_a_negative_zero_is_stored_as_zero(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)

    response = await save_thresholds(leader, task_id, (ENTITY, -0.0))

    await _saved(leader, task_id, response)
    assert "-0" not in response.text.split("agreementThresholds")[1].split("]")[0]
    stored = (await stored_task(account_db, task_id)).target_agreement_overrides[ENTITY]
    assert str(float(stored)) == "0.0"


async def test_an_output_type_that_is_not_listed_becomes_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒列到的輸出類型變成沒有填."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {ENTITY: 0.9})

    response = await save_thresholds(leader, task_id)

    read = await _saved(leader, task_id, response)
    assert thresholds_of(read)[ENTITY] == (None, 0.8)
    assert (await stored_task(account_db, task_id)).target_agreement_overrides == {}


def _items(value: object) -> list[dict[str, Any]]:
    return [threshold_entry(ENTITY, value)]


@pytest.mark.parametrize(
    ("thresholds", "field"),
    [
        (_items(None), "agreementThresholds.0.targetThreshold"),
        (_items("0.8"), "agreementThresholds.0.targetThreshold"),
        (_items(True), "agreementThresholds.0.targetThreshold"),
        ([{**threshold_entry(ENTITY, 0.8), "metric": "x"}], "agreementThresholds.0"),
        (_items(0.8) * 101, "agreementThresholds"),
        (None, "agreementThresholds"),
    ],
    ids=["null", "text", "boolean", "undeclared field", "101 items", "null list"],
)
async def test_a_list_of_the_wrong_shape_is_a_validation_failure(
    client: httpx.AsyncClient, account_db: AsyncSession, thresholds: object, field: str
) -> None:
    """Scenario: 沒帶或格式不對的目標門檻."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {ENTITY: 0.9})
    before = await read_detail(leader, task_id)
    body = sampling_body(before, agreementThresholds=thresholds)

    response = await send(leader, "PUT", sampling_path(task_id), body)

    errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert [e["field"] for e in errors] == [field]
    assert await read_detail(leader, task_id) == before


async def test_a_client_that_does_not_know_the_thresholds_never_clears_them(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒帶或格式不對的目標門檻 (沒帶 ``agreementThresholds``)."""
    leader, task_id = await create_sequence_task(client, account_db)
    await store_thresholds(account_db, task_id, {ENTITY: 0.9})
    before = await read_detail(leader, task_id)
    body = sampling_body(before, samplingValue=20)
    del body["agreementThresholds"]

    response = await send(leader, "PUT", sampling_path(task_id), body)

    errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert [(e["field"], e["code"]) for e in errors] == [("agreementThresholds", "missing")]
    assert await read_detail(leader, task_id) == before


async def test_a_default_registered_later_can_be_overridden(
    client: httpx.AsyncClient, account_db: AsyncSession, serve_defaults: ServeDefaults
) -> None:
    """Scenario: 替還沒校準的輸出類型補登預設門檻."""
    leader, task_id = await create_sequence_task(client, account_db)
    refused = await save_thresholds(leader, task_id, (NOT_CALIBRATED, 0.7))
    assert _problems(refused) == [("agreementThresholds.0.outputType", "threshold_not_allowed")]

    serve_defaults({NOT_CALIBRATED: 0.65})
    assert thresholds_of(await read_detail(leader, task_id))[NOT_CALIBRATED] == (None, 0.65)
    response = await save_thresholds(leader, task_id, (NOT_CALIBRATED, 0.7))

    read = await _saved(leader, task_id, response)
    assert thresholds_of(read)[NOT_CALIBRATED] == (0.7, 0.7)


async def test_the_same_thresholds_in_another_order_write_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)
    first = await save_thresholds(leader, task_id, (ENTITY, 0.9), (RELATION, 0.6))

    second = await save_thresholds(leader, task_id, (RELATION, 0.6), (ENTITY, 0.9))

    assert second.status_code == 200, second.text
    assert second.json()["data"] == first.json()["data"]


async def test_a_stale_revision_keeps_the_thresholds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_sequence_task(client, account_db)
    before = await read_detail(leader, task_id)
    assert (await save_thresholds(leader, task_id, (ENTITY, 0.9))).status_code == 200
    body = sampling_body(before, agreementThresholds=[threshold_entry(ENTITY, 0.5)])

    response = await send(leader, "PUT", sampling_path(task_id), body)

    assert_error(response, 409, "TASK_SETTINGS_CONFLICT")
    assert thresholds_of(await read_detail(leader, task_id))[ENTITY] == (0.9, 0.9)


async def test_a_save_clears_every_reset_mark(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 儲存抽樣設定後門檻的標示消失, although no value changed."""
    leader, task_id = await create_sequence_task(client, account_db)
    marks = [f"target_agreement_overrides.{key}" for key in (ENTITY, "gone")]
    await store_thresholds(account_db, task_id, {}, ["sampling_value", *marks])
    before = await read_detail(leader, task_id)

    response = await send(leader, "PUT", sampling_path(task_id), sampling_body(before))

    read = await _saved(leader, task_id, response)
    assert read["revision"] != before["revision"]
    assert read["resetSettings"] == []
    assert not any(t["wasReset"] for t in read["sampling"]["agreementThresholds"])
    assert (await stored_task(account_db, task_id)).reset_setting_keys == []
