"""``PUT /api/v1/tasks/{taskId}/task-dataset``: what a change of the source files leaves behind.

Spec task-dataset-replacement "換檔就是同一個資料集的後繼版本", "沒有資料集的舊草稿可以補上",
"只有靠資料的設定跟著變" and "筆數以平台數的為準"; api-contract §updateTaskDataset. What is
refused is in ``test_task_dataset_update_refused.py``, what fails on the way in
``test_task_dataset_update_rollback.py``.
"""

from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.db import Base
from tests.factories.datasets import CANARIES, SourceFile, source_file, stored_items
from tests.factories.tasks import add_draft_without_dataset
from tests.support.agreement import sampling_body, store_thresholds
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, dataset_files, versions_of
from tests.support.leak_scan import sent_statements
from tests.support.profile import set_cell
from tests.support.publications import ReadyTask, add_team, published, stored_runs
from tests.support.task_create import config_for
from tests.support.task_create_dataset import batches_of, canary_request, plain_file
from tests.support.task_list import sign_in, stored_task, user_id_of
from tests.support.task_settings import (
    guideline_fields,
    label_config_path,
    sampling_path,
    send,
    send_guideline,
    set_sampling,
)
from tests.support.trial_rounds import close_current_cycle
from tests.support.version_removal import removals

pytestmark = pytest.mark.integration

PAIR = {"inputType": "item_pair", "config": config_for("item_pair", ["single_label"])}


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


def _saved(response: httpx.Response) -> dict[str, Any]:
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    data: dict[str, Any] = response.json()["data"]
    return data


def _named(name: str, rows: int = 2) -> SourceFile:
    return replace(plain_file(rows), name=name)


def _row(stored: Base) -> dict[str, Any]:
    """Return every column of a stored row, to compare it with what it is later."""
    return {name: getattr(stored, name) for name in stored.__mapper__.columns.keys()}  # noqa: SIM118


async def _sources(draft: Draft) -> list[tuple[int, str, int]]:
    found = (await draft.dataset())["sources"]
    return [(each["ordinal"], each["name"], each["itemCount"]) for each in found]


# --- the next version -----------------------------------------------------------------


async def test_other_files_are_the_next_version(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[05-03-S67] Scenario: 換檔案就是後繼版本; the first version was used by a trial round."""
    files, roles = canary_request()
    draft = await create_draft(leader, files, fieldRoles=roles)
    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    await published(ReadyTask(draft.id, leader, team, roster))
    await close_current_cycle(audit_db, draft.id)
    [first] = await versions_of(audit_db, draft.id)
    [run] = await stored_runs(audit_db, draft.id)
    batches = [_row(batch) for batch in await batches_of(audit_db, first.id)]
    row = _row(first)
    items, stored = await stored_items(audit_db, first.id), dataset_files(tmp_path / "uploads")
    before = (await draft.detail())["revision"]

    data = _saved(await draft.replace([], [_named("next.json", 5)], fieldRoles={"text": "input"}))
    with removals(tmp_path) as worker:
        assert (await worker.remove(first.id)).result == "kept"

    versions = await versions_of(audit_db, draft.id)
    task = await stored_task(audit_db, draft.id)
    assert [(v.version_no, v.state, v.dataset_id) for v in versions] == [
        (1, "sealed", first.dataset_id),
        (2, "sealed", first.dataset_id),
    ]
    assert (versions[1].parent_version_id, task.dataset_version_id) == (first.id, versions[1].id)
    assert _row(versions[0]) == row
    assert [_row(batch) for batch in await batches_of(audit_db, first.id)] == batches
    assert await stored_items(audit_db, first.id) == items
    assert set(run.items) <= {item.item_id for item in items}
    assert dataset_files(tmp_path / "uploads") > stored
    assert (data["totalItemCount"], data["revision"] != before) == (5, True)
    assert data == await draft.detail()
    assert task.updated_at == versions[1].sealed_at == versions[1].created_at


async def test_files_are_added_after_the_ones_that_stay(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenarios: 追加檔案; 只改資料集不動目標門檻 (the save)."""
    draft = await create_draft(leader, [_named("a.json", 1_198)])
    await set_sampling(audit_db, draft.id, 60)
    await store_thresholds(audit_db, draft.id, {"single_label": 0.9})
    [first] = await versions_of(audit_db, draft.id)

    data = _saved(await draft.replace([1], [_named("b.json", 500)]))

    assert await _sources(draft) == [(1, "a.json", 1_198), (2, "b.json", 500)]
    assert data["totalItemCount"] == 1_698
    assert data["sampling"]["samplingValue"] == 204
    assert data["resetSettings"] == ["samplingValue"]
    [threshold] = data["sampling"]["agreementThresholds"]
    assert (threshold["targetThreshold"], threshold["wasReset"]) == (0.9, False)
    second = (await versions_of(audit_db, draft.id))[1]
    old, new = [await stored_items(audit_db, v.id) for v in (first, second)]
    assert [(i.row_no, i.public) for i in new[:1_198]] == [(i.row_no, i.public) for i in old]
    assert not {item.item_id for item in old} & {item.item_id for item in new}


async def test_one_file_goes(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 只移除其中一個檔案; what was declared for the others comes along."""
    kept, _ = canary_request(2)
    files = [replace(kept[0], name=name) for name in ("a.json", "b.json", "c.json")]
    draft = await create_draft(leader, files, fieldRoles={"text": "input"})
    [first] = await versions_of(audit_db, draft.id)

    _saved(await draft.replace([1, 3]))

    assert await _sources(draft) == [(1, "a.json", 2), (2, "c.json", 2)]
    second = (await versions_of(audit_db, draft.id))[1]
    old = await batches_of(audit_db, first.id)
    for before, after in zip((old[0], old[2]), await batches_of(audit_db, second.id), strict=True):
        assert before.classification_manifest == after.classification_manifest
        assert (before.source_ref, before.review_evidence) == (
            after.source_ref,
            after.review_evidence,
        )
        assert before.reviewed_at == after.reviewed_at
    answers = [item.answer for item in await stored_items(audit_db, second.id)]
    assert answers == [{CANARIES["answer_column"]: CANARIES["answer"]}] * 4


async def test_a_task_that_came_back_to_draft(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 退回草稿的任務換檔."""
    draft = await create_draft(leader, [plain_file(5)], samplingValue=2)
    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    ready = ReadyTask(draft.id, leader, team, roster)
    await published(ready)
    await close_current_cycle(audit_db, draft.id)

    _saved(await draft.replace([], [plain_file(8)]))
    await published(ready)

    first, second = [v.id for v in await versions_of(audit_db, draft.id)]
    runs = await stored_runs(audit_db, draft.id)
    for run, version in zip(runs, (first, second), strict=True):
        owned = {item.item_id for item in await stored_items(audit_db, version)}
        assert run.items and set(run.items) <= owned


async def test_a_leader_who_may_not_create_tasks(leader: Browser, matrix_db: AsyncEngine) -> None:
    """Scenario: 不能建立任務的負責人照樣換檔."""
    draft = await create_draft(leader, [plain_file()])
    await set_cell(matrix_db, "user", "task.create", False)

    options = await leader.request("GET", draft.path("task-settings-options"))
    assert options.json()["data"]["limits"]["datasetFilesMaxCount"] == 10
    _saved(await draft.replace([1], [plain_file()]))


# --- a draft without a dataset --------------------------------------------------------


async def test_a_draft_without_a_dataset_gets_its_first(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenarios: 沒有資料集的草稿可以補上; 存過的用途保留新檔案有的 (the platform's half)."""
    user = await user_id_of(audit_db, "leader@example.com")
    draft = Draft(leader, (await add_draft_without_dataset(audit_db, user)).id)
    rows = [{"id": n, "text": f"t {n}"} for n in range(50)]
    roles = {"text": "input", "label": "unused"}

    data = _saved(
        await draft.replace([], [source_file(rows, public=["id", "text"])], fieldRoles=roles)
    )

    [version] = await versions_of(audit_db, draft.id)
    assert (version.version_no, version.parent_version_id, version.state) == (1, None, "sealed")
    assert (data["totalItemCount"], data["sampling"]["samplingValue"]) == (50, 6)
    assert (data["fieldRoles"], data["fieldOrder"]) == ({"text": "input"}, ["text"])
    assert len(dataset_files(tmp_path / "uploads")) == 1


# --- which settings follow ------------------------------------------------------------


async def test_the_item_names_start_again_with_other_files(leader: Browser) -> None:
    """[03-03-S154] Scenarios: 換資料集後項目對名稱重新初始化; 只追加檔案時名稱不變."""
    rows = [{"premise": "x", "guess": "y"}] * 2
    file = source_file(rows, public=["premise", "guess"])
    roles = {"premise": "input", "guess": "input"}
    draft = await create_draft(leader, [file], fieldRoles=roles, **PAIR)
    detail = await draft.detail()
    detail["config"]["item_names"] = ["前提", "假設"]
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": "n.json"}
    assert (await send(leader, "PUT", label_config_path(draft.id), label)).status_code == 200

    added = _saved(await draft.replace([1], [file]))
    removed = _saved(await draft.replace([2]))
    assert added["config"]["item_names"] == ["前提", "假設"]
    assert removed["config"]["item_names"] == ["", ""]
    pair = {"sentence1": "input", "sentence2": "input"}
    other = source_file([dict.fromkeys(pair, "x")] * 2, public=list(pair))
    replaced = await draft.replace([], [other], fieldRoles=pair)

    data = _saved(replaced)
    # Two empty names stand for the names of the input columns; nothing of the old ones is left.
    assert (data["config"]["item_names"], data["fieldOrder"]) == (["", ""], list(pair))
    assert "前提" not in replaced.text and "假設" not in replaced.text
    assert data["configFileName"] == "n.json"


async def test_everything_else_stays(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 標記設定保留調過的內容; labels in the new file are not compared with them."""
    draft = await create_draft(leader, [plain_file(3)])
    _, roster = await add_team(audit_db, draft.id, annotators=1, reviewers=1, arbiters=1)
    detail = await draft.detail()
    options = detail["config"]["outputs"][0]["config"]["label_options"]
    options.append({"name": "neutral", "color": "#6366F1"})
    label = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}
    assert (await send(leader, "PUT", label_config_path(draft.id), label)).status_code == 200
    isolation = sampling_body(
        await draft.detail(), isolationEnabled=False, confirmIsolationOff=True
    )
    assert (await send(leader, "PUT", sampling_path(draft.id), isolation)).status_code == 200
    guideline = guideline_fields(await draft.detail(), annotatorGuidelineText="Mind the gap.")
    assert (await send_guideline(leader, draft.id, guideline)).status_code == 200
    before = await draft.detail()
    rows = [{"text": "a", "label": name} for name in ("positive", "a fourth one")]

    data = _saved(
        await draft.replace(
            [],
            [source_file(rows, public=["text", "label"])],
            fieldRoles={"text": "input", "label": "output"},
        )
    )

    for kept in ("config", "guideline", "review", "name", "outputTypes", "createdAt"):
        assert data[kept] == before[kept]
    assert len(data["config"]["outputs"][0]["config"]["label_options"]) == 3
    assert data["sampling"]["isolationEnabled"] is False
    assert data["sampling"]["isolationLastChange"] == before["sampling"]["isolationLastChange"]
    assert data["review"] == {"reviewerCount": len(roster), "arbiterCount": 1}


async def test_the_order_of_the_columns(leader: Browser) -> None:
    """Scenario: 儲存後順序仍照資料集 (the changes of the files)."""

    def file(*names: str, rows: int = 2) -> SourceFile:
        return source_file([dict.fromkeys(names, "x")] * rows, public=names)

    swapped = {"1": "input", "2": "input"}
    draft = await create_draft(leader, [file("2", "1", "note")], fieldRoles=swapped, **PAIR)

    added = _saved(await draft.replace([1], [file("note", "1", "2")], fieldRoles=swapped))
    replaced = _saved(await draft.replace([], [file("1", "2", "note")]))

    assert added["fieldOrder"] == ["2", "1"]
    assert replaced["fieldOrder"] == ["1", "2"]


async def test_kept_files_without_records_leave_the_order_to_the_new_ones(
    leader: Browser,
) -> None:
    rows = [{"1": "a", "2": "b"}] * 2
    files = [source_file(b"[]", public=["1", "2"]), source_file(rows, public=["1", "2"])]
    draft = await create_draft(leader, files, fieldRoles={"1": "input", "2": "input"}, **PAIR)

    data = _saved(await draft.replace([1], [source_file(rows, public=["2", "1"])]))

    assert (data["fieldOrder"], data["totalItemCount"]) == (["2", "1"], 2)


# --- the platform's own count ---------------------------------------------------------


async def test_the_platforms_own_count_decides(leader: Browser) -> None:
    """Scenario: 換檔案時筆數不同仍然照存 (the platform's half of 03-03-S383)."""
    draft = await create_draft(leader, [plain_file(20)])
    promised = await draft.impact([], files=1, records=100)

    data = _saved(await draft.replace([], [plain_file(50)]))

    assert promised.json()["data"]["resets"][0]["after"] == 12
    assert (data["totalItemCount"], data["sampling"]["samplingValue"]) == (50, 6)


# --- how it is written ----------------------------------------------------------------


@pytest.mark.parametrize(("kept", "is_bulk"), [([], True), ([1], False)])
async def test_only_new_files_alone_are_written_in_bulk(
    leader: Browser, app: FastAPI, kept: Sequence[int], is_bulk: bool
) -> None:
    """Copying a kept file is one statement for all its rows, which ``bulk_write`` is not for."""
    engine = app.state.engine.sync_engine
    draft = await create_draft(leader, [plain_file()])

    with sent_statements(engine) as sent:
        _saved(await draft.replace(kept, [plain_file()]))

    assert any("temp_store = MEMORY" in each for each in sent) is (
        is_bulk and engine.dialect.name == "sqlite"
    )
    writes = [each for each in sent if each.startswith(("INSERT", "UPDATE"))]
    assert writes[0].startswith("UPDATE task SET "), "the later of two stops first"


async def test_nothing_to_look_up_when_files_are_only_added(leader: Browser, app: FastAPI) -> None:
    """Scenario: 追加沒有發言者的檔案; what a conversation needs was found when it was imported."""
    thread = {"column": "turns", "text": "text", "speaker": "speaker"}
    thread |= dict.fromkeys(("turnId", "replyTo"))
    turn = {"text": "a", "speaker": "b"}
    draft = await create_draft(
        leader,
        [source_file([{"turns": [turn]}] * 2, public=["turns"])],
        fieldRoles={"turns": "input"},
        threadFields=thread,
    )
    quiet = source_file([{"turns": [{"text": "a"}]}] * 2, public=["turns"])

    with sent_statements(app.state.engine.sync_engine) as sent:
        data = _saved(await draft.replace([1], [quiet]))

    assert data["threadFields"] == thread
    assert not any(
        each.startswith("SELECT") and "public_payload" in each.split(" FROM ")[0] for each in sent
    )


async def test_the_name_is_saved_with_the_files(leader: Browser, audit_db: AsyncSession) -> None:
    draft = await create_draft(leader, [plain_file()])

    data = _saved(await draft.replace([1], [plain_file()], name="Renamed", listTitle="text"))

    assert (data["name"], data["listTitle"]) == ("Renamed", "text")
