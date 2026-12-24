"""Who may download an export, through the real login and matrix (api-contract §角色; 6.5).

Whoever is refused before the export is looked at gets one and the same answer for all of them,
whatever state they are in. Archived tasks have a file of their own.
"""

import uuid

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.modules.account.models import AccountSession
from app.modules.admin.models import AdminRolePermission
from app.modules.task.export_files import ExportFileStore
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.browser import Browser
from tests.support.export_states import every_state
from tests.support.profile import set_user
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    EXPORT_KEY,
    ExportTask,
    Shape,
    add_export,
    add_leader,
    app_files,
    audits,
    export_path,
    export_task,
    fetch,
    record,
    set_member,
    shape,
    signed_in,
)
from tests.support.task_list import set_task_cell

pytestmark = pytest.mark.integration

LEADER = "leader-one@example.com"
OTHER = "other-one@example.com"


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession, matrix_db: AsyncEngine) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def states(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> dict[str, uuid.UUID]:
    return await every_state(audit_db, task, files)


async def _one_answer(
    browser: Browser, task: ExportTask, states: dict[str, uuid.UUID], status: int, code: str
) -> Shape:
    """Assert that every export gets the same refusal, byte for byte, and return it."""
    answers = [await fetch(browser, task, export_id) for export_id in states.values()]
    for answer in answers:
        assert_status(answer, status, code)
        assert BODY not in answer.content
    shapes = {shape(answer) for answer in answers}
    assert len(shapes) == 1
    return shapes.pop()


async def test_nobody_downloads_without_a_session(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    states: dict[str, uuid.UUID],
) -> None:
    """Scenario: 沒有登入或帳號停用."""
    ended = await signed_in(audit_client, LEADER)
    await audit_db.execute(
        update(AccountSession)
        .where(AccountSession.user_id == task.leader)
        .values(revoked_at=utc_now())
    )
    await audit_db.commit()
    disabled = await signed_in(audit_client, OTHER)
    await set_user(audit_db, task.other, is_active=False)

    answers = {
        await _one_answer(browser, task, states, 401, "AUTH_REQUIRED")
        for browser in (Browser(audit_client), ended, disabled)
    }

    assert len(answers) == 1
    assert await audits(audit_db) == []


async def test_who_has_no_role_in_the_task_does_not_find_it(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    states: dict[str, uuid.UUID],
) -> None:
    """Scenario: 沒有生效的任務角色."""
    await export_task(audit_db, "two")
    await add_user(audit_db, email="admin@example.com", role="super_admin")
    for status in ("disabled", "removed", "invited"):
        member = await add_leader(audit_db, task.task_id, f"{status}@example.com")
        await set_member(audit_db, task, member, status)

    answers = set()
    for name in ("admin", "leader-two", "disabled", "removed", "invited"):
        browser = await signed_in(audit_client, f"{name}@example.com")
        answers.add(await _one_answer(browser, task, states, 404, "NOT_FOUND"))
        for path_task in (uuid.uuid4(), "not-a-uuid"):
            missing = await browser.request(
                "GET", export_path(path_task, states["ready"]), headers={"Accept-Language": "en"}
            )
            answers.add(shape(missing))

    assert len(answers) == 1
    assert await audits(audit_db) == []


@pytest.mark.parametrize("stored_on", [False, True])
async def test_reviewers_and_annotators_learn_nothing_about_a_file(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    states: dict[str, uuid.UUID],
    stored_on: bool,
) -> None:
    """Scenario: 審核員與標記員不知道檔案的狀況."""
    await add_leader(audit_db, task.task_id, "reviewer@example.com", role="reviewer")
    await add_leader(audit_db, task.task_id, "annotator@example.com", role="annotator")
    for role in ("reviewer", "annotator"):
        await set_task_cell(migrated_engine, role, EXPORT_KEY, stored_on)

    answers = set()
    for name in ("reviewer", "annotator"):
        browser = await signed_in(audit_client, f"{name}@example.com")
        answers.add(await _one_answer(browser, task, states, 403, "PERMISSION_DENIED"))

    assert len(answers) == 1
    assert await audits(audit_db) == []


@pytest.mark.parametrize("missing", [False, True])
async def test_a_leader_whose_permission_is_off_learns_nothing_about_a_file(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    states: dict[str, uuid.UUID],
    missing: bool,
) -> None:
    """Scenarios: 匯出資料被關掉的專案負責人, 權限矩陣沒有那一列."""
    if missing:
        async with migrated_engine.begin() as conn:
            await conn.execute(
                delete(AdminRolePermission).where(
                    AdminRolePermission.role_key == "project_leader",
                    AdminRolePermission.permission_key == EXPORT_KEY,
                )
            )
    else:
        await set_task_cell(migrated_engine, "project_leader", EXPORT_KEY, False)

    answers = {
        await _one_answer(
            await signed_in(audit_client, email), task, states, 403, "PERMISSION_DENIED"
        )
        for email in (LEADER, OTHER)
    }

    assert len(answers) == 1
    assert await audits(audit_db) == []


async def test_every_download_is_authorised_anew(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 每次下載重新檢查權限."""
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)
    browser = await signed_in(audit_client, LEADER)

    got = [(await fetch(browser, task, export_id)).status_code]
    for allowed in (False, True):
        await set_task_cell(migrated_engine, "project_leader", EXPORT_KEY, allowed)
        got.append((await fetch(browser, task, export_id)).status_code)
    await set_member(audit_db, task, task.leader, "disabled")
    got.append((await fetch(browser, task, export_id)).status_code)

    assert got == [200, 403, 200, 404]
    assert await record(audit_db, export_id) == before


async def test_a_leader_who_also_annotates_downloads_what_another_exported(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    states: dict[str, uuid.UUID],
) -> None:
    """Scenario: 不是當初匯出的專案負責人."""
    await add_membership(audit_db, task_id=task.task_id, user_id=task.other)
    browser = await signed_in(audit_client, OTHER)

    answers = {name: await fetch(browser, task, each) for name, each in states.items()}

    assert answers["ready"].content == BODY
    assert {name: answer.status_code for name, answer in answers.items()} == {
        "ready": 200,
        "processing": 409,
        "failed": 409,
        "expired": 409,
        "revoked": 409,
        "source deleted": 409,
        "gone": 409,
        "missing": 404,
    }
