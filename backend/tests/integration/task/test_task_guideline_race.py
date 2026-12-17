"""A guideline save racing a status change (spec task-settings "等待階段改不了強制顯示";
api-contract §updateTaskGuideline 錯誤; design D3).

A change of ``forceGuideline`` is written only while the task is a draft. When the task
leaves draft between the request's checks and the write, the refusal names the status it
reached: waiting for IAA confirmation is ``409 TASK_NOT_DRAFT``, a later status is
``409 TASK_GUIDELINE_LOCKED``; a text-only save still goes through while waiting.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Task
from app.modules.task.repository import TaskSectionRepository
from app.modules.task.statuses import TaskStatus
from tests.support.profile import assert_error
from tests.support.task_settings import create_task, guideline_fields, read_detail, send_guideline

pytestmark = pytest.mark.integration


def _move_first(monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine, status: TaskStatus) -> None:
    """Commit ``status`` on the task right before the guideline's conditional write."""
    original = TaskSectionRepository.update_guideline

    async def moved(self: Any, task_id: Any, **kwargs: Any) -> bool:
        async with engine.begin() as conn:
            await conn.execute(
                update(Task)
                .where(Task.id == task_id)
                .values(status=status, updated_at=Task.updated_at)
            )
        return await original(self, task_id, **kwargs)

    # nosemgrep: label-suite-test-self-mock-object -- T4 race injection, design D3
    monkeypatch.setattr(TaskSectionRepository, "update_guideline", moved)


@pytest.mark.parametrize(
    ("status", "code"),
    [
        ("waiting_iaa_confirmation", "TASK_NOT_DRAFT"),
        ("dry_run_in_progress", "TASK_GUIDELINE_LOCKED"),
    ],
)
async def test_a_policy_change_refused_by_a_race_names_the_reached_status(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
    status: TaskStatus,
    code: str,
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    _move_first(monkeypatch, migrated_engine, status)

    response = await send_guideline(leader, task_id, guideline_fields(before, forceGuideline=True))

    assert_error(response, 409, code)
    monkeypatch.undo()
    assert (await read_detail(leader, task_id))["guideline"] == before["guideline"]


async def test_a_text_change_still_saves_when_the_task_just_waits(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    _move_first(monkeypatch, migrated_engine, "waiting_iaa_confirmation")

    response = await send_guideline(
        leader, task_id, guideline_fields(before, annotatorGuidelineText="Changed.")
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["guideline"]["versionNo"] == 2
