"""What an annotator cannot learn from the instructions, their files and the confirmation (Hard
Rule 6; spec annotation-guideline-files "標記員只讀得到那一回合的標記員說明").

A file is known to exist only when it is in the annotators' group of the version the round was
published with. Everything else has to answer like a place that never was: in status, body and
headers, and with the very same statements, so that not even the time tells. Nothing here sorts
before it compares.
"""

import io
import logging
import re
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.task.models import TaskMembership
from tests.factories.tasks import add_membership
from tests.support.annotation_guideline import (
    asset,
    confirm,
    confirmations,
    current_guideline,
    open_file,
    send_confirmation,
    stored_asset,
)
from tests.support.annotation_list import ok_data, set_task
from tests.support.annotation_workspace import Workspace, add_workspace, save_guideline
from tests.support.annotation_world import World, annotation_world, world_records
from tests.support.leak_scan import said, sent_statements
from tests.support.publications import ReadyTask
from tests.support.task_create import MARKDOWN, PDF, stored_files
from tests.support.task_list import BASE_TIME, Role, sign_in, user_id_of
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

type Files = Callable[[uuid.UUID], list[dict[str, Any]]]
"""What stores the files of a group for a task and returns what a version keeps of them."""

CALLER = "caller@example.com"
MARKED = PDF + b"% CANARY-content"

_RANDOM = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{4}-\d\d-\d\dT[\d:.]+Z"
)


def _plain(response: httpx.Response) -> str:
    """Return all a response says, with its identifiers and times made the same."""
    return _RANDOM.sub("-", said(response))


@dataclass(frozen=True)
class Asked:
    """What one request answered and which statements it sent."""

    told: str
    sent: tuple[str, ...]


async def _asked(app: FastAPI, request: Awaitable[httpx.Response]) -> Asked:
    with sent_statements(app.state.engine.sync_engine) as sent:
        response = await request
    return Asked(_plain(response), tuple(sent))


async def _round(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    files: Files = lambda _task_id: [],
    reviewers: Files = lambda _task_id: [],
    email: str = CALLER,
    **guideline: Any,
) -> tuple[Workspace, uuid.UUID]:
    """Return an annotator in a round that demands reading, and the version it pins."""
    mine = await add_workspace(client, db, email=email)
    await set_task(db, mine.task.id, force_guideline=True)
    await save_guideline(
        db,
        mine.task.id,
        **{
            "annotator": "甲",
            "annotator_guideline_assets": files(mine.task.id),
            "reviewer_guideline_assets": reviewers(mine.task.id),
            **guideline,
        },
    )
    await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine, await current_guideline(db, mine.task.id)


# --- 審核員那一組 ---------------------------------------------------------------------


async def _everything(app: FastAPI, mine: Workspace, version: uuid.UUID) -> list[Asked]:
    """Ask for all there is and for what there is not, then confirm."""
    asked = [await _asked(app, mine.ask("annotation-workspace"))]
    asked += [await _asked(app, open_file(mine, index, version)) for index in range(4)]
    asked += [
        await _asked(app, open_file(mine, "CANARY-place", version)),
        await _asked(app, open_file(mine, 0, uuid.uuid4())),
        await _asked(app, open_file(mine, 0, version, runType="CANARY-stage")),
        await _asked(app, open_file(mine, 0, version, runType="official_run")),
        await _asked(app, open_file(mine, 0, version, group="reviewer", versionNo=1)),
        await _asked(app, send_confirmation(mine, uuid.uuid4())),
        await _asked(app, send_confirmation(mine, version, group="reviewer")),
        await _asked(app, send_confirmation(mine, version)),
        await _asked(app, mine.ask("annotation-workspace")),
    ]
    return asked


async def test_the_reviewers_instructions_show_nowhere(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[04-02-S378] Scenario: 標記員只看得到標記員那一組說明."""
    root = tmp_path / "uploads"

    def files(task_id: uuid.UUID) -> list[dict[str, Any]]:
        return [stored_asset(root, task_id, "a.pdf", PDF)]

    alone, alone_version = await _round(client, account_db, files=files)
    both, version = await _round(
        client,
        account_db,
        files=files,
        email="both@example.com",
        reviewer="CANARY 乙",
        reviewers=lambda task_id: [
            stored_asset(root, task_id, f"CANARY-{name}.pdf", MARKED) for name in "bc"
        ],
    )
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    usual = await _everything(app, alone, alone_version)
    told = await _everything(app, both, version)

    assert told == usual
    assert {each.told[:3] for each in told} == {"200", "404", "422"}
    [frame, first, *_] = told
    assert '"guidelineText":"甲"' in frame.told
    assert "a.pdf" in first.told and "%PDF" in first.told
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    for asked in ("annotation-guideline-files/CANARY-place", "runType=CANARY-stage"):
        logged = logged.replace(asked, "")
    for text in ("".join(each.told for each in told), logged):
        assert "CANARY" not in text
        assert "乙" not in text
    assert not any("reviewer_guideline" in each for asked in told for each in asked.sent)
    # The comparison is worth something: the number of the reviewers' files alone fails it.
    count = Asked(frame.told.replace('"guidelineFiles"', '"reviewerFiles":2,"guidelineFiles"'), ())
    assert count.told != usual[0].told


# --- 發布之後的變更、別人的確認 -----------------------------------------------------------


async def test_whatever_is_not_in_the_round_is_like_a_place_that_never_was(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, tmp_path: Path
) -> None:
    """Scenarios: 另存新版之後; 每一種不能讀的情況: added, replaced or removed after publication, an
    earlier version, the reviewers' files, another task's, and one the storage has lost."""
    db, root = account_db, tmp_path / "uploads"
    lost = PDF + b"% lost"
    mine, pinned = await _round(
        client,
        db,
        files=lambda task_id: [
            stored_asset(root, task_id, "a.pdf", PDF),
            stored_asset(root, task_id, "lost.pdf", lost),
        ],
        reviewer_guideline_assets=[asset(f"CANARY-{number}.pdf") for number in range(5)],
    )
    before = await _asked(app, open_file(mine, 0, pinned))
    frame = await _asked(app, mine.ask("annotation-workspace"))
    unknown = await _asked(app, open_file(mine, 4_321, pinned))
    [path] = [each for each in stored_files(root) if each.read_bytes() == lost]
    path.unlink()

    task_id = mine.task.id
    later = []
    for files in (
        [stored_asset(root, task_id, f"CANARY-{number}.pdf", MARKED) for number in range(4)],
        [stored_asset(root, task_id, "CANARY-replaced.pdf", MARKED)],
        [],
    ):
        await save_guideline(db, task_id, annotator="CANARY-new", annotator_guideline_assets=files)
        later.append(await current_guideline(db, task_id))
    other, theirs = await _round(client, db, email="other@example.com")
    assert other.task.id != task_id

    added = [await _asked(app, open_file(mine, index, pinned)) for index in (1, 2, 3)]
    versions = [
        await _asked(app, open_file(mine, 0, version))
        for version in (*later, theirs, uuid.uuid4(), "CANARY-no-id")
    ]
    after = await _asked(app, open_file(mine, 0, pinned))

    assert unknown.told.startswith("404")
    assert [*added, *versions] == [unknown] * 9
    # What is in the round stays as it was, whatever became of the task's newest version.
    assert (after, await _asked(app, mine.ask("annotation-workspace"))) == (before, frame)
    unread = await _asked(app, send_confirmation(mine, uuid.uuid4()))
    assert unread.told == unknown.told
    for version in (*later, theirs):
        assert await _asked(app, send_confirmation(mine, version)) == unread
    assert await confirmations(db) == []


async def _lose_the_role(db: AsyncSession, mine: Workspace, status: str) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == mine.member)
        .values(membership_status=status)
    )
    await db.commit()


async def _archive(db: AsyncSession, mine: Workspace, _status: str) -> None:
    by = await user_id_of(db, CALLER)
    await set_task(db, mine.task.id, archived_at=BASE_TIME, archived_by_user_id=by)


@pytest.mark.parametrize(
    ("lose", "how"),
    [(_lose_the_role, "disabled"), (_lose_the_role, "removed"), (_archive, "archived")],
    ids=["disabled", "removed", "archived"],
)
async def test_a_task_just_lost_tells_a_file_that_is_there_from_none_no_more(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    tmp_path: Path,
    lose: Callable[[AsyncSession, Workspace, str], Awaitable[None]],
    how: str,
) -> None:
    """Scenario: 看著檔案時失去角色: and a task that never was answers the same, too."""
    mine, pinned = await _round(
        client,
        account_db,
        files=lambda task_id: [stored_asset(tmp_path / "uploads", task_id, "a.pdf", MARKED)],
    )
    unknown = await _asked(app, open_file(mine, 7, pinned))
    assert (await open_file(mine, 0, pinned)).status_code == 200

    await lose(account_db, mine, how)
    there = await _asked(app, open_file(mine, 0, pinned))
    elsewhere = [
        await _asked(app, open_file(mine, index, version))
        for index, version in ((7, pinned), (0, uuid.uuid4()), ("x", "x"))
    ]
    confirming = [
        await _asked(app, send_confirmation(mine, version)) for version in (pinned, uuid.uuid4())
    ]
    ghost = Workspace(ReadyTask(uuid.uuid4(), mine.task.leader, (), ()), mine.browser, mine.member)
    nowhere = await _asked(app, open_file(ghost, 0, pinned))

    assert elsewhere == [there] * 3
    assert confirming == [confirming[0]] * 2
    assert {each.told for each in (there, nowhere, *confirming)} == {unknown.told}
    assert there.sent == nowhere.sent
    assert await confirmations(account_db) == []


async def test_what_others_confirmed_shows_in_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, tmp_path: Path
) -> None:
    """Scenario: 別人確認不影響我: the frame, the files, a refusal and one's own confirmation."""
    told = []
    for number, others in enumerate((0, 3)):
        mine, version = await _round(
            client,
            account_db,
            files=lambda task_id: [stored_asset(tmp_path / "uploads", task_id, "a.pdf", PDF)],
            email=f"a{number}@example.com",
        )
        for other in range(others):
            email = f"o{other}@example.com"
            await sign_in(client, account_db, email, Role(mine.task.id, "annotator"))
            await confirm(account_db, await user_id_of(account_db, email), version)
        told.append(await _everything(app, mine, version))

    assert told[0] == told[1]
    assert '"guidelineConfirmationRequired":true' in told[0][0].told
    assert '"guidelineConfirmationRequired":false' in told[0][-1].told


async def test_other_roles_change_nothing_of_the_instructions(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, tmp_path: Path
) -> None:
    """Scenario: 兼任的人讀到的相同."""
    mine, version = await _round(
        client,
        account_db,
        files=lambda task_id: [stored_asset(tmp_path / "uploads", task_id, "a.md", MARKDOWN)],
        reviewer="CANARY",
        reviewer_guideline_assets=[asset("CANARY.pdf")],
    )
    before = await _reads(app, mine, version)
    user_id = await user_id_of(account_db, CALLER)
    for role in ("reviewer", "project_leader"):
        await add_membership(account_db, task_id=mine.task.id, user_id=user_id, task_role=role)

    after = await _reads(app, mine, version)

    assert [each.told for each in after] == [each.told for each in before]
    assert "CANARY" not in "".join(each.told for each in after)


async def _reads(app: FastAPI, mine: Workspace, version: uuid.UUID) -> list[Asked]:
    asked = [await _asked(app, mine.ask("annotation-workspace"))]
    return asked + [await _asked(app, open_file(mine, index, version)) for index in (0, 1)]


# --- 測試集 ---------------------------------------------------------------------------


async def _instructions(world: World, app: FastAPI) -> tuple[list[str], list[str]]:
    """Return what the instructions tell, asked from two places of the list, and the files."""
    items = await world.drawn()
    mine = Workspace(
        ReadyTask(world.task_id, world.people["annotator"], (), ()),
        world.people["annotator"],
        uuid.uuid4(),
    )
    frames = [await mine.frame(item) for item in (items[0], items[3])]
    pinned = frames[0]["guidelineId"]
    kept = ("guidelineText", "guidelineFiles", "guidelineConfirmationRequired")
    told = [str({key: frame[key] for key in kept}) for frame in frames]
    asked = [_plain(await open_file(mine, index, pinned)) for index in (0, 1, 2)]
    asked.append(_plain(await send_confirmation(mine, pinned)))
    asked += [_plain(await open_file(mine, index, pinned)) for index in (0, 1, 2)]
    assert ok_data(await send_confirmation(mine, pinned))
    return told, asked


async def test_a_test_set_shows_in_none_of_the_instructions(
    app: FastAPI, migrated_engine: AsyncEngine, tmp_path: Path
) -> None:
    """Scenario: 只差測試集的兩個任務."""

    async def prepare(db: AsyncSession, task_id: uuid.UUID) -> None:
        await set_task(db, task_id, force_guideline=True)
        files = [
            stored_asset(tmp_path / "uploads", task_id, name, content)
            for name, content in (("a.pdf", PDF), ("b.md", MARKDOWN))
        ]
        await save_guideline(db, task_id, annotator="甲", annotator_guideline_assets=files)

    worlds = []
    for with_test_set in (False, True):
        records = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, records, prepare=prepare) as world:
            worlds.append(await _instructions(world, app))
            assert bool(await world.test_items()) is with_test_set

    assert worlds[0] == worlds[1]
    frames, asked = worlds[1]
    assert frames[0] == frames[1]
    assert asked[:3] == asked[4:]
    assert [each[:3] for each in asked] == ["200", "200", "404", "200", "200", "200", "404"]
    assert "CANARY" not in "".join([*frames, *asked])
