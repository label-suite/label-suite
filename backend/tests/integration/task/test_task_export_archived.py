"""Why an export of an archived task cannot be downloaded (design D19; export-files 6.4).

Nobody gets a file. Only somebody who still leads the task is told more than "not found".
"""

import uuid
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, delete, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.modules.admin.models import AdminRolePermission
from app.modules.task.export_files import ExportFileStore
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    EXPORT_KEY,
    ExportTask,
    add_export,
    add_leader,
    app_files,
    archive,
    audits,
    export_path,
    export_task,
    fetch,
    set_member,
    shape,
    signed_in,
    unarchive,
)
from tests.support.task_list import set_task_cell
from tests.unit.task.test_export_errors import CASES

pytestmark = pytest.mark.integration

REVOKED = next({"zh-TW": case[4], "en": case[5]} for case in CASES if case[2].endswith("REVOKED"))
LANGUAGES = ("zh-TW", "en")


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession, matrix_db: AsyncEngine) -> ExportTask:
    return await export_task(audit_db)


async def _others(db: AsyncSession, task: ExportTask) -> list[str]:
    """Write everybody who has a part in the task or none, but does not lead it now."""
    people = ["annotator@example.com", "admin@example.com", "leader-two@example.com"]
    await add_leader(db, task.task_id, "reviewer@example.com", role="reviewer")
    await add_leader(db, task.task_id, people[0], role="annotator")
    await add_user(db, email=people[1], role="super_admin")
    for status in ("disabled", "removed", "invited"):
        email = f"{status}@example.com"
        former = await add_leader(db, task.task_id, email)
        await set_member(db, task, former, status)
        people.append(email)
    return ["reviewer@example.com", *people]


@pytest.mark.parametrize("allowed", [True, False])
async def test_everybody_else_gets_the_not_found_of_a_task_that_does_not_exist(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    allowed: bool,
) -> None:
    """Scenario: 已封存任務的其他人都是同一個找不到."""
    elsewhere = await export_task(audit_db, "two")
    exports = (
        await add_export(audit_db, task, files),
        await add_export(audit_db, elsewhere, files),
        uuid.uuid4(),
    )
    people = await _others(audit_db, task)
    await archive(audit_db, task)
    await set_task_cell(migrated_engine, "project_leader", EXPORT_KEY, allowed)

    for email in people:
        browser = await signed_in(audit_client, email)
        for language in LANGUAGES:
            headers = {"Accept-Language": language}
            missing = await browser.request(
                "GET", export_path(uuid.uuid4(), exports[0]), headers=headers
            )
            assert_status(missing, 404, "NOT_FOUND")
            for export_id in exports:
                answer = await fetch(browser, task, export_id, language)
                assert shape(answer) == shape(missing), (email, language)

    assert await audits(audit_db) == []


@pytest.mark.parametrize("language", LANGUAGES)
async def test_a_leader_is_told_that_every_export_is_revoked(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    language: str,
) -> None:
    """Scenario: 已封存任務的專案負責人."""
    db = audit_db
    exports = [
        await add_export(db, task, files),
        await add_export(db, task),
        await add_export(db, task, failure_code="too_large"),
        await add_export(db, task, files, at=utc_now() - timedelta(days=30)),
        await add_export(db, task, files, source_deleted=True),
    ]
    await archive(db, task)

    for email in ("leader-one@example.com", "other-one@example.com"):
        browser = await signed_in(audit_client, email)
        for export_id in exports:
            answer = await fetch(browser, task, export_id, language)
            body = assert_status(answer, 409, "TASK_EXPORT_REVOKED")
            assert body["message"] == REVOKED[language]

    assert await audits(db) == []


async def _missing_cell(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_key == "project_leader",
                AdminRolePermission.permission_key == EXPORT_KEY,
            )
        )


async def _closed_cell(engine: AsyncEngine) -> None:
    await set_task_cell(engine, "project_leader", EXPORT_KEY, False)


async def test_a_leader_without_the_permission_is_told_that_and_nothing_else(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 已封存任務的專案負責人沒有匯出權限."""
    elsewhere = await export_task(audit_db, "two")
    exports = (
        await add_export(audit_db, task, files),
        uuid.uuid4(),
        await add_export(audit_db, elsewhere, files),
    )
    await archive(audit_db, task)
    browser = await signed_in(audit_client, "leader-one@example.com")

    answers = []
    for take_away in (_closed_cell, _missing_cell):
        await take_away(migrated_engine)
        answers += [await fetch(browser, task, export_id) for export_id in exports]

    assert_status(answers[0], 403, "PERMISSION_DENIED")
    assert len({shape(answer) for answer in answers}) == 1
    assert "revoked" not in answers[0].text


async def test_a_leader_does_not_find_what_the_task_does_not_have(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 已封存任務的專案負責人看不到的匯出."""
    elsewhere = await export_task(audit_db, "two")
    old = await add_export(audit_db, task, files, at=utc_now() - timedelta(days=367))
    foreign = await add_export(audit_db, elsewhere, files)
    await archive(audit_db, task)
    browser = await signed_in(audit_client, "leader-one@example.com")

    missing = await browser.request(
        "GET", export_path(uuid.uuid4(), old), headers={"Accept-Language": "en"}
    )
    for export_id in (uuid.uuid4(), foreign, old, "not-a-uuid"):
        assert shape(await fetch(browser, task, export_id)) == shape(missing)
    assert_status(missing, 404, "NOT_FOUND")


async def test_archiving_changes_the_reason_of_downloads_only(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenarios: 封存只影響下載的拒絕原因, 封存任務下載匯出檔的例外不放行."""
    export_id = await add_export(audit_db, task, files)
    await archive(audit_db, task)
    browser = await signed_in(audit_client, "leader-one@example.com")

    answer = await fetch(browser, task, export_id)

    assert_status(answer, 409, "TASK_EXPORT_REVOKED")
    assert BODY not in answer.content
    detail = await browser.request("GET", f"/api/v1/tasks/{task.task_id}")
    assert_status(detail, 404, "NOT_FOUND")
    overview = await browser.request("GET", f"/api/v1/tasks/{task.task_id}/task-overview")
    assert_status(overview, 404, "NOT_FOUND")


async def test_an_export_can_be_downloaded_again_once_its_task_is_back(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 封存解除之後又能下載."""
    export_id = await add_export(audit_db, task, files)
    browser = await signed_in(audit_client, "leader-one@example.com")
    await archive(audit_db, task)
    assert_status(await fetch(browser, task, export_id), 409, "TASK_EXPORT_REVOKED")

    await unarchive(audit_db, task)

    response = await fetch(browser, task, export_id)
    assert (response.status_code, response.content) == (200, BODY)


async def test_only_a_not_found_asks_whether_the_task_is_archived(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    export_id = await add_export(audit_db, task, files)
    elsewhere = await export_task(audit_db, "two")
    reviewer = await add_leader(audit_db, task.task_id, "reviewer@example.com", role="reviewer")
    await add_membership(audit_db, task_id=task.task_id, user_id=reviewer, task_role="annotator")
    leader = await signed_in(audit_client, "leader-one@example.com")
    without = await signed_in(audit_client, "reviewer@example.com")
    asked: list[str] = []

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        text = " ".join(statement.split())
        if text.startswith("SELECT task_membership.task_role") and "archived_at IS NOT" in text:
            asked.append(text)

    event.listen(Engine, "before_cursor_execute", watch)
    try:
        for browser, status in ((leader, 200), (without, 403), (Browser(audit_client), 401)):
            assert (await fetch(browser, task, export_id)).status_code == status
            assert asked == []
        assert (await fetch(leader, elsewhere, export_id)).status_code == 404
        assert len(asked) == 1
    finally:
        event.remove(Engine, "before_cursor_execute", watch)
