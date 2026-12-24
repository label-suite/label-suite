"""What goes with a version that was replaced and never used, and what stays (#1295).

Spec dataset-version "換掉而且沒有用過的舊版本刪掉內容", "刪掉內容之後只留版本紀錄" and "留下的版本
還在用的檔案不刪". The files are changed through the API and the deletion runs as in the worker.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import replace
from pathlib import Path

import httpx
import pytest
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.dataset.models import DatasetVersion
from app.modules.task.models import Task, TaskConfigVersion
from tests.conftest import TEST_DATABASE_URL
from tests.factories.datasets import SourceFile, source_file, stored_items
from tests.support.annotation_list import set_task
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, dataset_files
from tests.support.publications import ReadyTask, add_team, published
from tests.support.search_texts import prepare_search_texts
from tests.support.task_create import payload
from tests.support.task_create_dataset import canary_request, plain_file
from tests.support.task_list import sign_in, stored_task, user_id_of
from tests.support.trial_rounds import close_current_cycle
from tests.support.version_removal import (
    DELETED_AT,
    Below,
    Removals,
    below,
    deletions,
    removals,
    version_row_of,
    versions_of,
)

pytestmark = pytest.mark.integration

KEPT = "kept"
DELETED = "deleted"


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


@pytest.fixture
async def worker(audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[Removals]:
    with removals(tmp_path) as running:
        yield running


def _named(name: str, rows: int = 2, word: str = "text") -> SourceFile:
    records = [{"text": f"{word} {row}"} for row in range(1, rows + 1)]
    return replace(source_file(records, public=["text"]), name=name)


async def _saved(sent: Awaitable[httpx.Response]) -> None:
    response = await sent
    assert response.status_code == 200, response.text


async def _use(db: AsyncSession, draft: Draft, *, closed: bool = True) -> None:
    """Let a trial round use the version the task has now, and go back to draft."""
    team, roster = await add_team(db, draft.id, annotators=2, reviewers=1, arbiters=1)
    await published(ReadyTask(draft.id, draft.leader, team, roster))
    if closed:
        await close_current_cycle(db, draft.id)


async def test_an_unused_version_loses_its_content(
    leader: Browser, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """[05-03-S72] Scenario: 換檔時刪掉沒有回合用過的舊版本."""
    files, roles = canary_request(3)
    draft = await create_draft(leader, files, fieldRoles=roles)
    old_files = dataset_files(tmp_path / "uploads")
    [first] = await versions_of(audit_db, draft.id)
    assert await below(audit_db, first.id) == Below(1, 3, 3, 0)
    assert len(old_files) == 2  # the source file and the supporting document
    await _saved(draft.replace([], [_named("next.json", 5)], fieldRoles={"text": "input"}))
    new_files = dataset_files(tmp_path / "uploads") - old_files

    outcome = await worker.remove(first.id)

    assert (outcome.result, outcome.files) == (DELETED, 2)
    versions = await versions_of(audit_db, draft.id)
    assert [(each.version_no, each.state) for each in versions] == [
        (1, "content_deleted"),
        (2, "sealed"),
    ]
    assert (await stored_task(audit_db, draft.id)).dataset_version_id == versions[1].id
    assert (await below(audit_db, first.id)).is_empty
    assert await below(audit_db, versions[1].id) == Below(1, 5, 5, 0)
    assert dataset_files(tmp_path / "uploads") == new_files != set()


async def test_only_the_version_a_round_used_stays(
    leader: Browser, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """[05-03-S73] Scenario: 連換兩次只留用過的版本; the round is closed since."""
    files, roles = canary_request()
    draft = await create_draft(leader, files, fieldRoles=roles)
    await _use(audit_db, draft)
    [first] = await versions_of(audit_db, draft.id)
    used = await version_row_of(audit_db, first.id)
    items = await stored_items(audit_db, first.id)
    first_files = dataset_files(tmp_path / "uploads")
    await _saved(draft.replace([], [_named("two.json")], fieldRoles={"text": "input"}))
    await _saved(draft.replace([], [_named("three.json", 4)], fieldRoles={"text": "input"}))
    _, second, third = await versions_of(audit_db, draft.id)

    results = [(await worker.remove(each.id)).result for each in (first, second, third)]

    assert results == [KEPT, DELETED, KEPT]
    states = [each.state for each in await versions_of(audit_db, draft.id)]
    assert states == ["sealed", "content_deleted", "sealed"]
    assert await version_row_of(audit_db, first.id) == used
    assert await stored_items(audit_db, first.id) == items
    assert first_files < dataset_files(tmp_path / "uploads")
    assert (await stored_task(audit_db, draft.id)).dataset_version_id == third.id


async def test_a_file_the_new_version_uses_stays(
    leader: Browser, audit_db: AsyncSession, worker: Removals, tmp_path: Path
) -> None:
    """[05-03-S75] Scenario: 新版本還在用的檔案不刪: both came in one upload."""
    documented = [
        replace(_named(name, 3, name), evidence=(f"{name}.md", f"about {name}".encode()))
        for name in ("a.json", "b.json")
    ]
    draft = await create_draft(leader, documented)
    root = tmp_path / "uploads"
    before = {path.read_bytes(): path for path in dataset_files(root)}
    [first] = await versions_of(audit_db, draft.id)
    await _saved(draft.replace([1], [_named("c.json")]))

    outcome = await worker.remove(first.id)

    a, b = documented
    assert a.evidence is not None
    assert b.evidence is not None
    left = dataset_files(root)
    assert (outcome.result, outcome.files) == (DELETED, 2)
    assert {before[a.content], before[a.evidence[1]]} < left
    assert not {before[b.content], before[b.evidence[1]]} & left
    assert len(left) == 3
    second = (await versions_of(audit_db, draft.id))[1]
    assert [item.public["text"] for item in await stored_items(audit_db, second.id)] == [
        *("a.json 1", "a.json 2", "a.json 3", "text 1", "text 2")
    ]


async def test_only_the_record_of_the_version_stays(
    leader: Browser, audit_db: AsyncSession, worker: Removals
) -> None:
    """[05-03-S76] Scenario: 刪除舊版本留下不含內容的紀錄."""
    files, roles = canary_request()
    draft = await create_draft(leader, files, fieldRoles=roles)
    leader_id = await user_id_of(audit_db, "leader@example.com")
    [first] = await versions_of(audit_db, draft.id)
    before = await version_row_of(audit_db, first.id)
    await _saved(draft.replace([], [_named("two.json")], fieldRoles={"text": "input"}))
    await worker.remove(first.id)

    assert await version_row_of(audit_db, first.id) == {
        "id": first.id,
        "dataset_id": first.dataset_id,
        "version_no": 1,
        "parent_version_id": None,
        "state": "content_deleted",
        "content_digest": None,
        "digest_salt": None,
        "created_at": before["created_at"],
        "imported_by_user_id": leader_id,
        "sealed_at": before["sealed_at"],
        "content_deleted_at": DELETED_AT,
    }
    lineage = await leader.request("GET", draft.path("task-dataset-lineage"))
    assert lineage.status_code == 200, lineage.text
    assert '"parentVersionNo":1' in lineage.text
    await _saved(draft.replace([], [_named("three.json")]))
    numbers = [each.version_no for each in await versions_of(audit_db, draft.id)]
    assert numbers == [1, 2, 3]


async def test_the_audit_record_holds_the_version_number_only(
    leader: Browser, audit_db: AsyncSession, worker: Removals
) -> None:
    """Scenario: 刪除的稽核只有版本號."""
    draft = await create_draft(leader, [plain_file()])
    [first] = await versions_of(audit_db, draft.id)
    await _saved(draft.replace([], [_named("two.json")]))
    others = select(func.count()).select_from(AuditEvent)
    before = await audit_db.scalar(others)

    await worker.remove(first.id)

    assert await deletions(audit_db, first.id) == [
        {
            "actor": (None, "system"),
            "task": draft.id,
            "target": "dataset_version",
            "summary": {"changes": {}, "details": {"version_no": 1}},
            "personal": None,
        }
    ]
    assert await audit_db.scalar(others) == (before or 0) + 1


async def test_the_old_task_settings_stay(
    leader: Browser, audit_db: AsyncSession, worker: Removals
) -> None:
    """[05-03-S78] Scenario: 刪除舊版本不動任務的舊設定."""
    config = payload()["config"]
    config["outputs"][0]["config"]["label_options"] = [
        {"name": name, "color": "#10B981"} for name in ("正向", "負向")
    ]
    old = replace(source_file([{"review_text": "x"}] * 2, public=["review_text"]))
    draft = await create_draft(leader, [old], fieldRoles={"review_text": "input"}, config=config)
    [first] = await versions_of(audit_db, draft.id)
    of_task = select(TaskConfigVersion).where(TaskConfigVersion.task_id == draft.id)
    [settings] = (await audit_db.scalars(of_task)).all()
    stored_payload, settings_id = settings.config_payload, settings.id
    assert "正向" in str(stored_payload)
    await _saved(draft.replace([], [_named("two.json")], fieldRoles={"text": "input"}))

    await worker.remove(first.id)

    await audit_db.rollback()
    stored = await audit_db.get_one(TaskConfigVersion, settings_id, populate_existing=True)
    assert stored.config_payload == stored_payload
    assert "review_text" in str(stored.config_payload)
    detail = await draft.detail()
    assert "review_text" not in str(detail)


async def test_no_search_text_of_the_version_is_left(
    leader: Browser, audit_db: AsyncSession, worker: Removals
) -> None:
    """clarification P12: a publication that is refused leaves texts, and they are content.

    They neither keep the version alive nor outlive it, on either database: SQLite only looks at
    foreign keys on a connection that asked for it, and the worker's has.
    """
    draft = await create_draft(leader, [_named("one.json", 4)])
    [first] = await versions_of(audit_db, draft.id)
    await prepare_search_texts(audit_db, draft.id)
    assert await below(audit_db, first.id) == Below(1, 4, 4, 4)
    await _saved(draft.replace([], [_named("two.json", 3)]))
    await prepare_search_texts(audit_db, draft.id)
    if TEST_DATABASE_URL is None:
        with worker.engine.connect() as connection:
            assert connection.execute(text("PRAGMA foreign_keys")).scalar_one() == 1

    outcome = await worker.remove(first.id)

    assert outcome.result == DELETED
    assert (await below(audit_db, first.id)).is_empty
    left = (await audit_db.execute(text("SELECT search_text FROM task_item_search_text"))).all()
    assert len(left) == 3
    second = (await versions_of(audit_db, draft.id))[1]
    assert await below(audit_db, second.id) == Below(1, 3, 3, 3)


async def test_an_archived_task_changes_nothing(
    leader: Browser, audit_db: AsyncSession, worker: Removals
) -> None:
    """Scenario: 已封存的任務一樣刪."""
    draft = await create_draft(leader, [plain_file()])
    [first] = await versions_of(audit_db, draft.id)
    await _saved(draft.replace([], [_named("two.json")]))
    leader_id = await user_id_of(audit_db, "leader@example.com")
    await set_task(audit_db, draft.id, archived_at=DELETED_AT, archived_by_user_id=leader_id)

    assert (await worker.remove(first.id)).result == DELETED

    second = (await versions_of(audit_db, draft.id))[1]
    assert (second.state, await below(audit_db, second.id)) == ("sealed", Below(1, 2, 2, 0))


# --- 少一個條件就不刪 ---------------------------------------------------------------------

type World = Callable[[AsyncSession, Draft], Awaitable[uuid.UUID]]


async def _replace_once(db: AsyncSession, draft: Draft) -> uuid.UUID:
    [*_, newest] = await versions_of(db, draft.id)
    await _saved(draft.replace([], [_named("next.json")]))
    return newest.id


async def _bind(db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None) -> None:
    await db.execute(update(Task).where(Task.id == task_id).values(dataset_version_id=version_id))
    await db.commit()


async def _used_and_back_to_draft(db: AsyncSession, draft: Draft) -> uuid.UUID:
    await _use(db, draft)
    return await _replace_once(db, draft)


async def _open_round(db: AsyncSession, draft: Draft) -> uuid.UUID:
    """A version an open round uses cannot be replaced; the row says it was all the same."""
    [first] = await versions_of(db, draft.id)
    await _saved(draft.replace([], [_named("next.json")]))
    second = (await versions_of(db, draft.id))[1]
    await _bind(db, draft.id, first.id)
    await _use(db, draft, closed=False)
    await _bind(db, draft.id, second.id)
    return first.id


async def _still_bound(db: AsyncSession, draft: Draft) -> uuid.UUID:
    return (await versions_of(db, draft.id))[0].id


async def _successor_not_bound(db: AsyncSession, draft: Draft) -> uuid.UUID:
    first = await _replace_once(db, draft)
    await _bind(db, draft.id, None)
    return first


async def _another_dataset_bound(db: AsyncSession, draft: Draft) -> uuid.UUID:
    first = await _replace_once(db, draft)
    other = await create_draft(draft.leader, [plain_file()])
    [elsewhere] = await versions_of(db, other.id)
    await _bind(db, other.id, None)
    await _bind(db, draft.id, elsewhere.id)
    return first


async def _a_draft(db: AsyncSession, draft: Draft) -> uuid.UUID:
    first = await _replace_once(db, draft)
    row = await version_row_of(db, first)
    drafted = uuid.uuid4()
    db.add(
        DatasetVersion(
            id=drafted,
            dataset_id=row["dataset_id"],
            version_no=9,
            parent_version_id=first,
            state="draft",
            digest_salt="0" * 64,
            imported_by_user_id=row["imported_by_user_id"],
        )
    )
    await db.commit()
    return drafted


async def _no_such(db: AsyncSession, draft: Draft) -> uuid.UUID:
    await _replace_once(db, draft)
    return uuid.uuid4()


MISSING: dict[str, World] = {
    "a round used it and the task went back to draft": _used_and_back_to_draft,
    "a round that is still open uses it": _open_round,
    "the task is still bound to it": _still_bound,
    "no task is bound to the next version": _successor_not_bound,
    "the task is bound to another dataset": _another_dataset_bound,
    "it is a draft": _a_draft,
    "there is no such version": _no_such,
}


@pytest.mark.parametrize("world", MISSING.values(), ids=MISSING.keys())
async def test_a_version_that_misses_a_condition_stays(
    leader: Browser,
    audit_db: AsyncSession,
    worker: Removals,
    tmp_path: Path,
    world: World,
) -> None:
    """Scenario: 少一個條件就不刪."""
    draft = await create_draft(leader, [_named("one.json", 3)])
    version_id = await world(audit_db, draft)
    files = dataset_files(tmp_path / "uploads")
    everything = await _state(audit_db)

    outcome = await worker.remove(version_id)

    assert (outcome.result, outcome.files) == (KEPT, 0)
    assert await _state(audit_db) == everything
    assert dataset_files(tmp_path / "uploads") == files


async def _state(db: AsyncSession) -> list[list[str]]:
    """Return every row a deletion could touch."""
    await db.rollback()
    tables = (
        *("dataset", "dataset_version", "dataset_import_batch", "dataset_item"),
        *("dataset_item_private", "task", "task_config_version", "audit_events"),
    )
    return [
        sorted(str(tuple(row)) for row in await db.execute(text(f"SELECT * FROM {table}")))  # noqa: S608
        for table in tables
    ]
