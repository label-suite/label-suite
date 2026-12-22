"""``createTaskPublication`` publishes rounds and the official run (spec task-publication;
system-design §發布的交易, §每次發布的留存).

Real login, real authorization, real transactions. The dataset is one the tests control;
the last test uses the stand-in the Lite tier ships. "The round ended" is written by
``end_round``, because ending it belongs to #1147.
"""

import hashlib
import uuid
from collections import Counter
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import Task, TaskGuidelineVersion, TaskMembership
from app.modules.task.run_selection import SELECTION_ALGORITHM_VERSION, draw
from app.modules.task.service.dataset_sources import StandInDatasetSource, is_stand_in_version
from tests.support.agreement import store_thresholds
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import (
    FIRST_ROUND,
    NOTHING,
    ReadyTask,
    StoredRun,
    add_ready_task,
    end_round,
    left_behind,
    next_round,
    notes,
    official,
    overview_path,
    published,
    send_publication,
    status_records,
    stored_runs,
)
from tests.support.task_list import stored_task
from tests.support.task_settings import create_task
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]


@pytest.fixture
def source(serve_source: Serve) -> ScriptedDatasetSource:
    """Serve a dataset of 100 items."""
    scripted = ScriptedDatasetSource(item_ids(100))
    serve_source(scripted)
    return scripted


async def test_creating_a_task_makes_no_list(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S206] Scenario: 建立任務時不預建清單."""
    _, task_id = await create_task(audit_client, audit_db)

    assert await left_behind(audit_db) == NOTHING
    assert (await stored_task(audit_db, task_id)).current_run_cycle_id is None


async def test_publishing_a_round_makes_its_list(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S207] Scenario: 新增回合才建立清單; 發布成功的回應."""
    task = await add_ready_task(audit_client, audit_db)

    response = await send_publication(task.leader, task.id)

    assert response.status_code == 201, response.text
    assert response.headers["Location"] == overview_path(task.id)
    assert response.headers["Cache-Control"] == "private, no-store"
    data = response.json()["data"]
    assert data.pop("publishedAt").endswith("Z")
    assert data == {
        "kind": "dry_run",
        "cycleNo": 1,
        "roundNo": 1,
        "itemCount": 20,
        "annotatorsPerItem": 3,
    }
    (run,) = await stored_runs(audit_db, task.id)
    assert len(run.items) == len(set(run.items)) == 20 == run.run.item_count
    assert set(run.items) <= set(source.items)
    assert run.round is not None
    assert (run.round.sampling_value, run.round.iaa_computation_status) == (20, "pending")
    stored = await stored_task(audit_db, task.id)
    assert (stored.status, stored.current_run_cycle_id) == ("dry_run_in_progress", run.cycle.id)


def _picture(run: StoredRun) -> tuple[Any, ...]:
    return (run.run.id, run.items, run.slots, run.run.item_count)


async def test_a_new_round_does_not_reuse_the_old_list(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S208] Scenario: 新回合不重用舊清單."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    before = _picture((await stored_runs(audit_db, task.id))[0])

    data = await published(task, next_round(1))

    first, second = await stored_runs(audit_db, task.id)
    assert (data["cycleNo"], data["roundNo"], data["itemCount"]) == (1, 2, 20)
    assert _picture(first) == before
    assert len(second.items) == 20
    assert first.cycle.id == second.cycle.id
    assert second.round is not None
    assert second.round.prior_round_findings == notes()["priorRoundFindings"]
    assert second.round.no_change_reason == notes()["noChangeReason"]
    assert second.round.guideline_change_summary is None
    assert (await stored_task(audit_db, task.id)).status == "dry_run_in_progress"


async def _add_guideline(db: AsyncSession, task_id: uuid.UUID, version_no: int) -> uuid.UUID:
    """Make a new guideline version the task's current one."""
    version = TaskGuidelineVersion(
        id=uuid.uuid4(),
        task_id=task_id,
        version_no=version_no,
        annotator_guideline_text=f"測試用的說明 {version_no}",
        annotator_guideline_assets=[],
        reviewer_guideline_text="",
        reviewer_guideline_assets=[],
        content_digest=f"{version_no}" * 64,
    )
    db.add(version)
    await db.flush()
    await db.execute(
        update(Task).where(Task.id == task_id).values(current_guideline_version_id=version.id)
    )
    await db.commit()
    return version.id


async def test_a_round_records_the_guideline_version_of_its_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S209] Scenario: 建立回合時寫入當時的指引版本."""
    task = await add_ready_task(audit_client, audit_db)
    second = await _add_guideline(audit_db, task.id, 2)

    await published(task)

    (run,) = await stored_runs(audit_db, task.id)
    assert run.round is not None
    assert run.round.guideline_version_id == run.run.guideline_version_id == second


async def test_a_round_keeps_its_guideline_version(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S120] Scenario: 回合釘住當時的指引版本."""
    task = await add_ready_task(audit_client, audit_db)
    second = await _add_guideline(audit_db, task.id, 2)
    await published(task)
    await end_round(audit_db, task.id)
    third = await _add_guideline(audit_db, task.id, 3)

    await published(task, next_round(1))

    runs = await stored_runs(audit_db, task.id)
    assert [run.run.guideline_version_id for run in runs] == [second, third]
    assert [run.round.guideline_version_id for run in runs if run.round] == [second, third]


async def test_a_draft_that_came_back_starts_a_new_cycle(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 退回草稿之後開新的一輪."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await close_current_cycle(audit_db, task.id)
    before = _picture((await stored_runs(audit_db, task.id))[0])

    data = await published(task)

    assert (data["cycleNo"], data["roundNo"]) == (2, 1)
    first, second = await stored_runs(audit_db, task.id)
    assert _picture(first) == before
    assert first.cycle.selection_seed != second.cycle.selection_seed
    assert (await stored_task(audit_db, task.id)).current_run_cycle_id == second.cycle.id


async def test_a_round_never_draws_what_the_cycle_has_used(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S210] Scenario: 抽樣排除本輪已用過的樣本."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1))

    first, second = await stored_runs(audit_db, task.id)

    assert not set(first.items) & set(second.items)
    # The stored seed alone replays both lists, whatever order the source gives (S274).
    seed = first.cycle.selection_seed
    backwards = list(source.items)[::-1]
    assert draw(backwards, frozenset(), seed, 20) == first.items
    assert draw(backwards, frozenset(first.items), seed, 20) == second.items


async def test_isolation_does_not_let_rounds_overlap(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S256] Scenario: 樣本不重疊與開關無關."""
    task = await add_ready_task(audit_client, audit_db)
    await audit_db.execute(update(Task).where(Task.id == task.id).values(isolation_enabled=False))
    await audit_db.commit()

    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1))

    first, second = await stored_runs(audit_db, task.id)
    assert not set(first.items) & set(second.items)


async def test_a_new_cycle_may_draw_old_items(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, serve_source: Serve
) -> None:
    """[03-03-S328] Scenario: 新一輪可以抽到舊樣本."""
    serve_source(ScriptedDatasetSource(item_ids(21)))
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await close_current_cycle(audit_db, task.id)

    await published(task)

    first, second = await stored_runs(audit_db, task.id)
    assert len(set(first.items) & set(second.items)) >= 19
    assert (first.cycle.cycle_no, second.cycle.cycle_no) == (1, 2)


async def test_the_official_run_takes_what_the_rounds_left(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S214] Scenario: 正式標記筆數是扣掉試標的剩餘."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)

    data = await published(task, official(1))

    del data["publishedAt"]
    assert data == {
        "kind": "official_run",
        "cycleNo": 1,
        "roundNo": None,
        "itemCount": 80,
        "annotatorsPerItem": 1,
    }
    first, run = await stored_runs(audit_db, task.id)
    assert set(run.items) == set(source.items) - set(first.items)
    assert run.round is None
    assert run.snapshot.requested_sampling_value is None
    assert (await stored_task(audit_db, task.id)).status == "official_run_in_progress"


async def test_the_official_run_gives_one_annotator_each_item_in_turn(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S215] Scenario: 正式標記一筆一個人且輪流分派."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, official(1))

    run = (await stored_runs(audit_db, task.id))[1]

    assert all(len(members) == 1 for members in run.slots.values())
    counts = Counter(run.assignees)
    assert [counts[member] for member in task.annotators] == [27, 27, 26]
    assert run.assignees[:3] == list(task.annotators)


async def test_a_task_has_one_official_run(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S216] Scenario: 一個任務只能發一次正式標記."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, official(1))
    before = await left_behind(audit_db)

    again = await send_publication(task.leader, task.id, official(1))

    assert (again.status_code, again.json()["code"]) == (409, "TASK_PUBLICATION_STATE_CHANGED")
    assert await left_behind(audit_db) == before


async def test_the_first_round_needs_no_notes(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S212] Scenario: 第一回合不必填修訂紀錄."""
    task = await add_ready_task(audit_client, audit_db)

    assert (await published(task, {**FIRST_ROUND, "revisionNotes": None}))["roundNo"] == 1

    (run,) = await stored_runs(audit_db, task.id)
    assert run.round is not None
    assert (
        run.round.prior_round_findings,
        run.round.guideline_change_summary,
        run.round.no_change_reason,
    ) == (None, None, None)


async def test_every_trial_item_has_its_annotators_evenly(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 每一筆剛好幾位而且筆數平均 (as stored)."""
    task = await add_ready_task(audit_client, audit_db, annotators=5)

    await published(task)

    (run,) = await stored_runs(audit_db, task.id)
    assert all(len(members) == len(set(members)) == 3 for members in run.slots.values())
    assert Counter(run.assignees) == dict.fromkeys(task.annotators, 12)
    for stop in range(1, 21):
        counts = Counter(run.assignees[: stop * 3])
        spread = [counts[member] for member in task.annotators]
        assert max(spread) - min(spread) <= 1


async def test_a_disabled_platform_account_still_active_in_the_task_is_assigned(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 平台帳號停用但任務裡仍啟用的標記員照樣被指派."""
    task = await add_ready_task(audit_client, audit_db)
    owner = select(TaskMembership.user_id).where(TaskMembership.id == task.annotators[0])
    await audit_db.execute(
        update(User).where(User.id == owner.scalar_subquery()).values(is_active=False)
    )
    await audit_db.commit()

    await published(task)

    (run,) = await stored_runs(audit_db, task.id)
    assert all(set(members) == set(task.annotators) for members in run.slots.values())


# --- 發布時留存每個輸出類型的指標與生效門檻 ---------------------------------------------


async def test_a_round_freezes_the_metric_and_threshold_of_every_output_type(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    serve_defaults: Callable[[Mapping[str, float | None]], None],
) -> None:
    """Scenario: 已發布的回合不受登錄改變影響."""
    outputs = ("entity_recognition", "relation_identification")
    task = await add_ready_task(audit_client, audit_db, outputs=outputs)
    await store_thresholds(audit_db, task.id, {"entity_recognition": 0.9})
    await published(task)
    frozen = (await stored_runs(audit_db, task.id))[0].snapshot.target_agreement_overrides

    serve_defaults({"relation_identification": 0.8})
    await end_round(audit_db, task.id)
    await published(task, next_round(1))

    first, second = (r.snapshot for r in await stored_runs(audit_db, task.id))
    assert first.target_agreement_overrides == frozen
    assert {k: v["threshold"] for k, v in frozen.items()} == {
        "entity_recognition": 0.9,
        "relation_identification": 0.75,
    }
    assert all(set(v) == {"metric", "threshold"} for v in frozen.values())
    assert all(
        set(v["metric"]) == {"zh-TW", "en"} and all(v["metric"].values()) for v in frozen.values()
    )
    assert second.target_agreement_overrides["relation_identification"]["threshold"] == 0.8


async def test_an_output_type_the_platform_does_not_list_can_be_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 平台名單以外的輸出類型也能發布 (Hard Rule 5)."""
    task = await add_ready_task(audit_client, audit_db, outputs=("made_up_type", "single_label"))

    await published(task)

    (run,) = await stored_runs(audit_db, task.id)
    frozen = run.snapshot.target_agreement_overrides
    assert set(frozen) == {"made_up_type", "single_label"}
    assert frozen["made_up_type"] == {"metric": None, "threshold": None}


async def test_a_publication_keeps_what_replays_it(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, official(1))

    runs = await stored_runs(audit_db, task.id)

    stored = await stored_task(audit_db, task.id)
    for run in runs:
        text = "\n".join(str(item) for item in run.items)
        expected = hashlib.sha256(text.encode()).hexdigest()
        assert run.snapshot.selected_item_digest == expected
        assert run.snapshot.selection_manifest_ref == f"run-items:sha256:{expected}"
        assert run.snapshot.selection_seed == run.cycle.selection_seed
        assert run.snapshot.selection_algorithm_version == SELECTION_ALGORITHM_VERSION
        assert run.snapshot.min_annotators == 3
        assert run.cycle.dataset_version_id == source.version_id
        assert run.cycle.config_version_id == stored.current_config_version_id
        assert run.run.created_at == run.snapshot.locked_at
    assert [r.snapshot.requested_sampling_value for r in runs] == [20, None]
    records = await status_records(audit_db, task.id)
    assert [record.payload_summary["details"] for record in records] == [
        {"reason_code": "dry_run_published"},
        {"reason_code": "official_run_published"},
    ]


# --- 替身 -------------------------------------------------------------------------------


async def test_a_task_can_be_published_with_the_stand_in(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    serve_source: Serve,
) -> None:
    """Scenario: 以替身發布."""
    serve_source(StandInDatasetSource())
    task: ReadyTask = await add_ready_task(audit_client, audit_db, declared=100)

    await published(task)

    overview = (await task.leader.request("GET", overview_path(task.id))).json()["data"]
    assert (overview["totalItemCount"], overview["officialPoolItemCount"]) == (100, 80)
    (run,) = await stored_runs(audit_db, task.id)
    assert len(run.items) == 20
    assert is_stand_in_version(task.id, run.cycle.dataset_version_id)
    assert await audit_db.scalar(select(func.count()).select_from(User)) is not None
