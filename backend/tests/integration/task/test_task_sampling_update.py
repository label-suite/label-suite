"""Saving a task's sampling section (spec task-settings "儲存抽樣設定的檢查全有或全無",
"關掉資料隔離要帶確認且隔離真的變動才寫異動紀錄"; api-contract §updateTaskSampling).

One save is all or nothing: any rule problem writes nothing, all problems are listed. Turning
isolation off needs ``confirmIsolationOff``; a real change of isolation writes one
``task.isolation_changed`` record in the same transaction, which the settings then show as
the last change. Saving clears the reset mark of the sample.
"""

import uuid
from collections.abc import Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEntry, AuditEntryError, AuditEvent, AuditRecorder
from app.core.db import get_db
from app.modules.task.service import (
    TaskSectionUpdateService,
    build_task_section_update_service,
    get_task_section_update_service,
)
from tests.support.agreement import sampling_body
from tests.support.browser import Browser
from tests.support.member_audit import audit_events
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task, user_id_of
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    detail_path,
    read_detail,
    sampling_path,
    send,
)

pytestmark = pytest.mark.integration


async def _save(browser: Browser, task_id: uuid.UUID, **changes: Any) -> httpx.Response:
    detail = await read_detail(browser, task_id)
    return await send(browser, "PUT", sampling_path(task_id), sampling_body(detail, **changes))


async def _audit_rows(db: AsyncSession, task_id: uuid.UUID) -> int:
    await db.rollback()
    # Creating the task sealed its dataset, which is a record too.
    count = await db.scalar(
        select(func.count())
        .select_from(AuditEvent)
        .where(AuditEvent.task_id == task_id, AuditEvent.action != "dataset_version.sealed")
    )
    return count or 0


def _problems(response: httpx.Response) -> list[tuple[str, str]]:
    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    return [(e["field"], e["code"]) for e in body["errors"]]


async def test_a_valid_save_stores_all_three_values(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, samplingValue=99, minAnnotators=3)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["sampling"] == {
        "latestRoundItemCount": None,
        "samplingValue": 99,
        "minAnnotators": 3,
        "isolationEnabled": True,
        "isolationLastChange": None,
        "agreementThresholds": [
            {
                "outputType": "single_label",
                "targetThreshold": None,
                "effectiveThreshold": 0.8,
                "wasReset": False,
            }
        ],
    }
    assert data["revision"] != before["revision"]
    task = await stored_task(account_db, task_id)
    assert (task.sampling_value, task.min_annotators) == (99, 3)


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"samplingValue": 100}, [("samplingValue", "out_of_range")]),
        ({"samplingValue": 0}, [("samplingValue", "out_of_range")]),
        ({"minAnnotators": 0}, [("minAnnotators", "below_minimum")]),
        ({"minAnnotators": -1}, [("minAnnotators", "below_minimum")]),
        (
            {"samplingValue": 100, "minAnnotators": 0},
            [("samplingValue", "out_of_range"), ("minAnnotators", "below_minimum")],
        ),
    ],
)
async def test_a_value_out_of_its_range_is_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    changes: dict[str, Any],
    expected: list[tuple[str, str]],
) -> None:
    """[03-03-S130] Scenarios: 抽樣筆數的範圍會擋; 最少標記者數的下限會擋."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, **changes)

    assert _problems(response) == expected
    assert await read_detail(leader, task_id) == before


async def test_one_annotator_can_be_saved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S130] Scenario: 最少標記者數的下限會擋, the least that is not refused."""
    leader, task_id = await create_task(client, account_db)

    response = await _save(leader, task_id, minAnnotators=1)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["sampling"]["minAnnotators"] == 1
    assert (await stored_task(account_db, task_id)).min_annotators == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        *(("samplingValue", value) for value in ("5", 5.0, 2**31)),
        *(("minAnnotators", value) for value in ("1", 1.5)),
    ],
)
async def test_a_value_that_is_not_a_strict_integer_is_a_validation_failure(
    client: httpx.AsyncClient, account_db: AsyncSession, field: str, value: object
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await _save(leader, task_id, **{field: value})

    assert assert_status(response, 422, "VALIDATION_FAILED")["errors"][0]["field"] == field


async def test_one_bad_value_writes_nothing_at_all(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """A valid sample with a minimum of 0 stores neither (the sampling half of S91)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, samplingValue=20, minAnnotators=0)

    assert _problems(response) == [("minAnnotators", "below_minimum")]
    after = await read_detail(leader, task_id)
    assert after == before
    assert after["sampling"]["samplingValue"] == 12


async def test_turning_isolation_off_needs_the_confirmation(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 關掉資料隔離要先警示 (the server half)."""
    leader, task_id = await create_task(audit_client, audit_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, isolationEnabled=False)

    assert_error(response, 409, "TASK_ISOLATION_OFF_UNCONFIRMED")
    assert await read_detail(leader, task_id) == before
    assert await _audit_rows(audit_db, task_id) == 0


async def test_a_real_isolation_change_is_recorded_each_time(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 關掉資料隔離之後再打開, two records and the last one shown."""
    leader, task_id = await create_task(audit_client, audit_db)

    off = await _save(leader, task_id, isolationEnabled=False, confirmIsolationOff=True)
    same = await _save(leader, task_id, samplingValue=30)
    on = await _save(leader, task_id, isolationEnabled=True)

    assert off.status_code == 200, off.text
    change = off.json()["data"]["sampling"]["isolationLastChange"]
    assert (change["before"], change["after"]) == (True, False)
    assert change["changedBy"] == {"name": "王小明", "deletedCode": None}
    assert change["changedAt"].endswith("Z")
    assert same.json()["data"]["sampling"]["isolationLastChange"] == change
    assert on.status_code == 200, on.text
    last = on.json()["data"]["sampling"]["isolationLastChange"]
    assert (last["before"], last["after"]) == (False, True)
    assert await _audit_rows(audit_db, task_id) == 2
    await audit_db.rollback()
    of_task = select(AuditEvent).where(AuditEvent.task_id == task_id).order_by(AuditEvent.id)
    sealed, *rows = (await audit_db.scalars(of_task)).all()
    assert sealed.action == "dataset_version.sealed"
    assert {row.action for row in rows} == {"task.isolation_changed"}
    assert all(
        row.payload_summary["details"] == {"reason_code": "sampling_settings"} for row in rows
    )
    assert "@example.com" not in str([row.payload_summary for row in rows])


async def test_each_isolation_change_is_recorded_and_only_the_last_is_shown(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S259] Off and on again: two records, and no answer carries the earlier one."""
    leader, task_id = await create_task(audit_client, audit_db)
    leader_id = await user_id_of(audit_db, "leader@example.com")

    off = await _save(leader, task_id, isolationEnabled=False, confirmIsolationOff=True)
    on = await _save(leader, task_id, isolationEnabled=True)

    assert (off.status_code, on.status_code) == (200, 200), off.text + on.text
    first, second = await audit_events(audit_db)
    for event, before in ((first, True), (second, False)):
        assert (event.action, event.task_id) == ("task.isolation_changed", task_id)
        assert (event.actor_user_id, event.actor_role) == (leader_id, "user")
        assert event.payload_summary == {
            "changes": {"isolation_enabled": {"from": before, "to": not before}},
            "details": {"reason_code": "sampling_settings"},
        }
    assert first.occurred_at < second.occurred_at
    earlier = off.json()["data"]["sampling"]["isolationLastChange"]["changedAt"]
    for path in (detail_path(task_id), f"/api/v1/tasks/{task_id}"):
        read = await leader.request("GET", path)
        assert read.status_code == 200, read.text
        assert earlier not in read.text
        assert read.text.count("isolationLastChange") <= 1
    last = (await read_detail(leader, task_id))["sampling"]["isolationLastChange"]
    assert (last["before"], last["after"]) == (False, True)


async def test_changing_another_setting_of_a_draft_leaves_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S414] Scenario: 草稿期改設定不留紀錄."""
    leader, task_id = await create_task(audit_client, audit_db)
    assert (await _save(leader, task_id, minAnnotators=3)).status_code == 200
    before = await audit_db.scalar(select(func.count()).select_from(AuditEvent))
    await audit_db.commit()

    response = await _save(leader, task_id, minAnnotators=2)

    assert response.status_code == 200, response.text
    sampling = response.json()["data"]["sampling"]
    assert (sampling["minAnnotators"], sampling["isolationEnabled"]) == (2, True)
    assert sampling["isolationLastChange"] is None
    assert await audit_db.scalar(select(func.count()).select_from(AuditEvent)) == before
    assert await audit_events(audit_db) == []


async def test_a_save_clears_the_reset_mark_of_the_sample(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 基本資料重設的抽樣筆數標到下一次儲存抽樣設定 (cleared)."""
    leader, task_id = await create_task(client, account_db)
    detail = await read_detail(leader, task_id)
    reset = await send(
        leader,
        "PUT",
        basic_info_path(task_id),
        {
            "revision": detail["revision"],
            "name": detail["name"],
            "categories": ["classification", "generation"],
            "inputType": detail["inputType"],
            "outputTypes": ["single_label", "free_text"],
            "fieldRoles": detail["fieldRoles"],
            "threadFields": detail["threadFields"],
            "listTitle": detail["listTitle"],
            "acknowledgeResets": True,
        },
    )
    assert reset.json()["data"]["resetSettings"] == ["samplingValue"]

    response = await _save(leader, task_id)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["resetSettings"] == []
    assert response.json()["data"]["revision"] != reset.json()["data"]["revision"]


async def test_sending_back_what_was_read_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id)

    assert response.json()["data"] == before


async def test_a_stale_revision_is_a_conflict(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    assert (await _save(leader, task_id, samplingValue=20)).status_code == 200

    response = await send(
        leader, "PUT", sampling_path(task_id), sampling_body(before, samplingValue=30)
    )

    assert_error(response, 409, "TASK_SETTINGS_CONFLICT")
    assert (await read_detail(leader, task_id))["sampling"]["samplingValue"] == 20


class FailingRecorder(AuditRecorder):
    """Refuses every record, as a registration mismatch would."""

    def record(self, session: Any, entry: AuditEntry) -> AuditEvent | None:
        raise AuditEntryError("unregistered_action", entry.action)


@pytest.fixture
def failing_audit(app: FastAPI) -> Iterator[None]:
    def build(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskSectionUpdateService:
        return build_task_section_update_service(db, recorder=FailingRecorder())

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D5
    app.dependency_overrides[get_task_section_update_service] = build
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D5
    app.dependency_overrides.pop(get_task_section_update_service, None)


async def test_a_failed_audit_record_leaves_the_sampling_unwritten(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, failing_audit: None
) -> None:
    """Scenario: 一次儲存是全有或全無 (the isolation record and the values)."""
    leader, task_id = await create_task(audit_client, audit_db)
    before = await read_detail(leader, task_id)

    response = await _save(
        leader, task_id, samplingValue=40, isolationEnabled=False, confirmIsolationOff=True
    )

    assert_status(response, 500, "INTERNAL_ERROR")
    assert await read_detail(leader, task_id) == before
    assert await _audit_rows(audit_db, task_id) == 0
