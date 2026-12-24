"""The files are replaced while a publication prepares the search texts of the old ones (#1295).

Spec dataset-version "刪掉的資料讀不到". Preparing takes several transactions, and the version it
reads is one nobody has used, so its content may be deleted between any two of them. That counts
as changed settings: the publication starts again with what the task is bound to now.
"""

import io
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import Engine, delete, event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.util import await_only

from app.modules.task.models import TaskItemSearchText
from app.scripts.fill_search_texts import run
from tests.conftest import make_test_database_settings
from tests.factories.datasets import SourceFile, source_file
from tests.support.dataset_change import Draft, create_draft
from tests.support.publications import (
    NOTHING,
    ReadyTask,
    add_team,
    left_behind,
    published,
    send_publication,
    stored_runs,
)
from tests.support.search_texts import stored_texts
from tests.support.task_authz import assert_status
from tests.support.task_list import sign_in, stored_task
from tests.support.trial_rounds import close_current_cycle
from tests.support.version_removal import Removals, removals, versions_of

pytestmark = pytest.mark.integration

READING = "dataset_item.public_payload"
WRITING = "INSERT INTO task_item_search_text"


def _file(word: str) -> SourceFile:
    return source_file([{"text": f"CANARY-{word} {n}"} for n in range(100)], public=["text"])


@dataclass
class Scene:
    """A draft that can be published, and whoever replaces its files."""

    task: ReadyTask
    draft: Draft
    db: AsyncSession
    worker: Removals

    async def replace(self, word: str) -> None:
        """Replace the files and delete the content of the version before."""
        before = (await stored_task(self.db, self.draft.id)).dataset_version_id
        assert before is not None
        response = await self.draft.replace([], [_file(word)])
        assert response.status_code == 200, response.text
        assert (await self.worker.remove(before)).result == "deleted"

    async def texts(self) -> list[str]:
        """Return the texts of the settings the task has now, which are in lower case."""
        version = (await stored_task(self.db, self.draft.id)).current_config_version_id
        return [text for text, _, _ in (await stored_texts(self.db, version)).values()]


@pytest.fixture
async def scene(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, tmp_path: Path
) -> AsyncIterator[Scene]:
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [_file("early")], fieldRoles={"text": "input"})
    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    with removals(tmp_path) as worker:
        yield Scene(ReadyTask(draft.id, leader, team, roster), draft, audit_db, worker)


@contextmanager
def _before(text: str, change: Callable[[int], Awaitable[None]]) -> Iterator[list[int]]:
    """Await ``change`` with 1, 2, ... before each statement of any engine that holds ``text``.

    What ``change`` itself sends does not count.
    """
    calls: list[int] = []
    changing = False

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        nonlocal changing
        if changing or text not in " ".join(statement.split()):
            return
        calls.append(len(calls) + 1)
        changing = True
        try:
            await_only(change(calls[-1]))
        finally:
            changing = False

    event.listen(Engine, "before_cursor_execute", before)
    try:
        yield calls
    finally:
        event.remove(Engine, "before_cursor_execute", before)


@pytest.mark.parametrize("step", [READING, WRITING], ids=["reading", "writing"])
async def test_files_replaced_while_preparing_are_the_ones_published(
    scene: Scene, step: str
) -> None:
    """Scenario: 讀到一半換了版本就讀新的: a publication never fails for it."""

    async def change(call: int) -> None:
        if call == 1:
            await scene.replace("late")

    with _before(step, change):
        response = await send_publication(scene.task.leader, scene.draft.id)

    assert response.status_code == 201, response.text
    (run_row,) = await stored_runs(scene.db, scene.draft.id)
    used = run_row.cycle.dataset_version_id
    first, second = await versions_of(scene.db, scene.draft.id)
    assert (first.state, second.state) == ("content_deleted", "sealed")
    assert used == second.id
    texts = await scene.texts()
    assert len(texts) == 100
    assert all(text.startswith("canary-late") for text in texts)


async def test_files_replaced_every_time_end_the_request(scene: Scene) -> None:
    """After the tries a publication has anyway, the answer is the one for changed settings."""

    async def change(call: int) -> None:
        await scene.replace(f"file {call}")

    with _before(WRITING, change) as calls:
        response = await send_publication(scene.task.leader, scene.draft.id)

    assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert "CANARY" not in response.text
    assert calls == [1, 2, 3]
    assert (await stored_task(scene.db, scene.draft.id)).status == "draft"
    assert await left_behind(scene.db) == NOTHING


async def test_the_command_fills_a_published_version_while_files_are_replaced(
    scene: Scene, tmp_path: Path
) -> None:
    """The command reads what a cycle uses, which is never deleted, so it just goes on.

    Meanwhile the task goes back to draft and gets other files twice; the version in between is
    the one that nobody used.
    """
    await published(scene.task)
    used = (await stored_task(scene.db, scene.draft.id)).current_config_version_id
    await scene.db.execute(delete(TaskItemSearchText))
    await scene.db.commit()
    out, err = io.StringIO(), io.StringIO()

    async def change(call: int) -> None:
        if call == 1:
            await close_current_cycle(scene.db, scene.draft.id)
            assert (await scene.draft.replace([], [_file("second")])).status_code == 200
            await scene.replace("third")

    with _before(READING, change) as calls:
        code = await run([], stdout=out, stderr=err, settings=make_test_database_settings(tmp_path))

    assert calls
    assert (code, err.getvalue()) == (0, "")
    assert out.getvalue().splitlines() == [f"searchTexts={used} items=100"]
    texts = [text for text, _, _ in (await stored_texts(scene.db, used)).values()]
    assert len(texts) == 100
    assert all(text.startswith("canary-early") for text in texts)
    states = [each.state for each in await versions_of(scene.db, scene.draft.id)]
    assert states == ["sealed", "content_deleted", "sealed"]
