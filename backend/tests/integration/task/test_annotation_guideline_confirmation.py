"""Recording that an annotator has read the instructions (spec annotation-guideline-gate "確認只記
自己讀過的那一版", "確認跟任務一起保留而且別人看不到")."""

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.config import Settings
from app.core.permissions import PermissionKey
from app.core.upload_storage import UploadStorage
from app.modules.account.models import User
from app.modules.task.models import TaskGuidelineVersion
from app.modules.task.schemas import TASK_SETTINGS_REQUEST_MAX_BYTES
from app.modules.task.service import AnnotationGuidelineService
from tests.support.annotation_guideline import (
    CONFIRMATION,
    asset,
    confirmations,
    current_guideline,
    send_confirmation,
)
from tests.support.annotation_list import ok_data, set_task
from tests.support.annotation_workspace import (
    Workspace,
    add_workspace,
    part_path,
    save_guideline,
)
from tests.support.annotation_writes import Desk, label
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.task_authz import assert_status
from tests.support.task_list import BASE_TIME, Role, set_task_cell, sign_in, user_id_of
from tests.support.trial_rounds import RoundRow, add_trial_round
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"
DONE = {"guidelineConfirmationRequired": False}


async def _demanding(
    client: httpx.AsyncClient, db: AsyncSession, **guideline: Any
) -> tuple[Workspace, RoundRow, uuid.UUID]:
    """Return the caller's workspace in a round that demands reading, and the version it pins."""
    mine = await add_workspace(client, db, email=CALLER)
    await set_task(db, mine.task.id, force_guideline=True)
    await save_guideline(db, mine.task.id, **{"annotator": "Read it.", **guideline})
    run = await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine, run, await current_guideline(db, mine.task.id)


async def _asked(mine: Workspace) -> bool:
    required: bool = (await mine.frame())["guidelineConfirmationRequired"]
    return required


async def test_a_confirmation_is_kept_once_with_its_first_time(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 重複與同時確認: one after the other."""
    mine, _, version = await _demanding(client, account_db)
    before = datetime.now(UTC)
    assert await _asked(mine)

    first = await send_confirmation(mine, version)
    stored = await confirmations(account_db)
    again = await send_confirmation(mine, version)

    assert ok_data(first) == ok_data(again) == DONE
    assert first.headers["Cache-Control"] == "private, no-store"
    [(user_id, version_id, at)] = stored
    assert (user_id, version_id) == (await user_id_of(account_db, CALLER), version)
    assert before <= at <= datetime.now(UTC)
    assert await confirmations(account_db) == stored
    assert not await _asked(mine)


async def test_confirming_at_the_same_moment_keeps_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 重複與同時確認: together."""
    mine, _, version = await _demanding(client, account_db)

    told = await asyncio.gather(*(send_confirmation(mine, version) for _ in range(4)))

    assert [ok_data(each) for each in told] == [DONE] * 4
    assert len(await confirmations(account_db)) == 1


@pytest.mark.parametrize(
    "changes",
    [
        {"userId": str(uuid.uuid4())},
        {"confirmedAt": "2026-12-20T10:00:00.000Z"},
        {"runType": "final"},
        {"runType": None},
        {"guidelineId": "not-an-id"},
        {"guidelineId": None},
    ],
    ids=lambda changes: next(iter(changes)),
)
async def test_what_is_not_asked_for_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, changes: dict[str, Any]
) -> None:
    """Scenario: 送來別人的身分或多的欄位."""
    mine, _, version = await _demanding(client, account_db)

    response = await send_confirmation(mine, version, **changes)

    assert_status(response, 422, "VALIDATION_FAILED")
    assert await confirmations(account_db) == []


async def test_who_is_refused_before_the_body_is_read(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenarios: 送來別人的身分或多的欄位 (no CSRF); 沒有登入、權限關掉與形狀不對."""
    mine, _, version = await _demanding(client, account_db)
    outsider = await sign_in(client, account_db, "o@example.com")
    path = part_path(mine.task.id, CONFIRMATION)

    assert_status(await send_confirmation(mine, version, csrf=False), 403, "CSRF_FAILED")
    nobody = Workspace(mine.task, Browser(client), mine.member)
    assert_status(await send_confirmation(nobody, version), 401, "AUTH_REQUIRED")
    unread = await outsider.request("PUT", path, csrf=True, content=b"{")
    assert_status(unread, 404, "NOT_FOUND")
    large = await mine.browser.request(
        "PUT", path, csrf=True, content=b" " * (TASK_SETTINGS_REQUEST_MAX_BYTES + 1)
    )
    assert_status(large, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", allowed=False)
    assert_status(await send_confirmation(mine, version), 403, "PERMISSION_DENIED")
    assert await confirmations(account_db) == []


def _same(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = assert_status(response, 404, "NOT_FOUND")
    return {key: value for key, value in body.items() if key not in ("traceId", "timestamp")}


async def test_only_the_version_of_the_round_can_be_confirmed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種不能讀的情況, for a confirmation: nothing is recorded."""
    db = account_db
    mine, _, pinned = await _demanding(client, db)
    old = await db.scalar(
        select(TaskGuidelineVersion.id).where(
            TaskGuidelineVersion.task_id == mine.task.id, TaskGuidelineVersion.version_no == 1
        )
    )
    await save_guideline(db, mine.task.id, annotator="Newer.")
    newer = await current_guideline(db, mine.task.id)
    foreign = await add_workspace(client, db, email="other@example.com")
    theirs = await current_guideline(db, foreign.task.id)
    idle = await sign_in(client, db, "i@example.com", Role(mine.task.id, "annotator"))
    outsider = await sign_in(client, db, "o@example.com")

    told = [
        _same(await send_confirmation(mine, version))
        for version in (old, newer, theirs, uuid.uuid4())
    ]
    told.append(_same(await send_confirmation(mine, pinned, runType="official_run")))
    for browser in (idle, outsider):
        somebody = Workspace(mine.task, browser, mine.member)
        told.append(_same(await send_confirmation(somebody, pinned)))
    by = await user_id_of(db, CALLER)
    await set_task(db, mine.task.id, archived_at=BASE_TIME, archived_by_user_id=by)
    told.append(_same(await send_confirmation(mine, pinned)))

    assert all(each == told[0] for each in told)
    assert await confirmations(db) == []


@pytest.mark.parametrize(
    ("forced", "guideline"),
    [
        (False, {}),
        (True, {"annotator": " ", "reviewer": "CANARY"}),
        (True, {"annotator": "", "reviewer_guideline_assets": [asset("CANARY.pdf")]}),
    ],
)
async def test_what_need_not_be_confirmed_is_not_recorded(
    client: httpx.AsyncClient, account_db: AsyncSession, forced: bool, guideline: dict[str, Any]
) -> None:
    """Scenario: 不需要確認時不記."""
    mine, _, version = await _demanding(client, account_db, **guideline)
    await set_task(account_db, mine.task.id, force_guideline=forced)

    assert ok_data(await send_confirmation(mine, version)) == DONE

    assert await confirmations(account_db) == []
    if not forced:
        await set_task(account_db, mine.task.id, force_guideline=True)
        assert await _asked(mine)


async def test_nothing_is_refused_to_somebody_who_has_not_confirmed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有確認仍讀得到題目: reading, saving and submitting."""
    mine, run, version = await _demanding(client, account_db)
    item = mine.task.items[0]
    before = await mine.question(item)
    await send_confirmation(mine, version)
    assert await mine.question(item) == before

    unread, unread_run, _ = await _another(client, account_db)
    desk = Desk(unread, unread_run, account_db)
    assert (await desk.wrote("draft", label()))["status"] == "saved"
    assert (await desk.wrote("submission", label()))["status"] == "submitted"
    assert await _asked(unread)
    assert run.run_id != unread_run.run_id


async def _another(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Workspace, RoundRow, uuid.UUID]:
    """Return a second task that demands reading, of another annotator who has not confirmed."""
    mine = await add_workspace(client, db, email="unread@example.com")
    await set_task(db, mine.task.id, force_guideline=True)
    await save_guideline(db, mine.task.id, annotator="Read it.")
    run = await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine, run, await current_guideline(db, mine.task.id)


CONFIRMED = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)


async def _confirm_at(
    app: FastAPI, db: AsyncSession, mine: Workspace, version: uuid.UUID, at: datetime
) -> None:
    """Confirm as the caller through the service itself, with this time on its clock."""
    grant = AccessGrant(
        principal=Principal(
            user_id=await user_id_of(db, CALLER), session_id=uuid.uuid4(), role="user"
        ),
        key=PermissionKey.ANNOTATION_ANNOTATE,
        task_id=mine.task.id,
        task_roles=frozenset({"annotator"}),
        effective_roles=frozenset({"annotator"}),
        acting_role="annotator",
        matrix_version=1,
    )
    settings: Settings = app.state.settings
    storage = UploadStorage(settings.upload_storage_root)
    service = AnnotationGuidelineService(db, storage=storage, clock=lambda: at)
    await service.confirm(grant, "dry_run", version)


async def test_a_confirmation_outlives_the_account_without_a_name(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[04-02-S383] Scenario: 帳號刪除後確認紀錄還在."""
    db = audit_db
    mine, _, version = await _demanding(audit_client, db)
    user_id = await user_id_of(db, CALLER)
    await _confirm_at(app, db, mine, version, CONFIRMED)
    boss, _ = await admin(audit_client, db)
    status = await boss.request(
        "PUT", f"{user_path(user_id)}/account-status", csrf=True, json={"status": "inactive"}
    )
    assert status.status_code == 200, status.text
    deleted = await boss.request("DELETE", user_path(user_id), csrf=True)
    assert deleted.status_code == 204, deleted.text

    [row] = await confirmations(db)

    assert row == (user_id, version, CONFIRMED)
    task_id = await db.scalar(
        select(TaskGuidelineVersion.task_id).where(TaskGuidelineVersion.id == version)
    )
    assert task_id == mine.task.id
    left = await db.get_one(User, user_id, populate_existing=True)
    assert CALLER not in f"{left.name} {left.email}"


# --- 句數 ---------------------------------------------------------------------------


async def test_a_confirmation_costs_few_statements_however_long_the_share_is(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    counted = []
    for number, items in enumerate((1, 5)):
        mine = await add_workspace(client, account_db, email=f"a{number}@example.com")
        await set_task(account_db, mine.task.id, force_guideline=True)
        await save_guideline(account_db, mine.task.id, annotator="Read it.")
        await add_trial_round(account_db, mine.task.id, holders=[mine.member] * items)
        version = await current_guideline(account_db, mine.task.id)
        # What the grant costs is not of interest here, and is there in every refusal.
        with sent_statements(app.state.engine.sync_engine) as granted:
            await send_confirmation(mine, version, runType="official_run")
        with sent_statements(app.state.engine.sync_engine) as sent:
            ok_data(await send_confirmation(mine, version))
        counted.append((_asking(sent), _asking(sent) - _asking(granted)))

    assert counted[0] == counted[1]
    assert counted[0][1] <= 3


def _asking(sent: list[str]) -> int:
    return len([each for each in sent if each.startswith(("SELECT", "INSERT", "UPDATE"))])


async def test_the_time_is_the_platforms_own(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It is the service's clock, and a later confirmation does not move the first one."""
    mine, _, version = await _demanding(client, account_db)
    await _confirm_at(app, account_db, mine, version, CONFIRMED)

    assert ok_data(await send_confirmation(mine, version)) == DONE

    [(_, _, at)] = await confirmations(account_db)
    assert at == CONFIRMED
