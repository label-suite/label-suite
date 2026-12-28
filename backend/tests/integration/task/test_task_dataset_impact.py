"""``POST /api/v1/tasks/{taskId}/task-dataset-impacts``: what changing the source files resets.

Spec task-dataset-replacement "儲存前先說會重設什麼", "資料集至少留一個檔案",
"有已匯入的檔案時不能換資料列來源" and "上限把保留的檔案算進去"; api-contract
§createTaskDatasetImpact. It is asked before the files are sent, so nothing about the
content of the new ones is known, and it writes nothing. Who may ask is in
``test_task_dataset_authz.py``.
"""

import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.factories.tasks import add_draft_without_dataset
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, problems_of, state_of
from tests.support.leak_scan import forbidden_statement, sent_statements
from tests.support.profile import assert_error
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_settings import impact_path, send, set_sampling

pytestmark = pytest.mark.integration

MB = 1024 * 1024


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


@pytest.fixture
async def draft(leader: Browser) -> Draft:
    """A task with two files of 3 and 4 records."""
    return await create_draft(leader, [plain_file(3), plain_file(4)])


def _resets(response: httpx.Response) -> list[dict[str, Any]]:
    assert response.status_code == 200, response.text
    assert set(response.json()["data"]) == {"resets"}
    found: list[dict[str, Any]] = response.json()["data"]["resets"]
    return found


async def test_only_the_sample_follows_the_files(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-03-S365] Scenario: 只改資料集不動目標門檻 (the figures of the confirmation)."""
    draft = await create_draft(leader, [plain_file(1_198)])
    await set_sampling(audit_db, draft.id, 60)
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")

    response = await draft.impact([1], files=1, records=500, size=20_000)

    assert _resets(response) == [{"setting": "samplingValue", "current": 60, "after": 204}]
    assert response.headers["Cache-Control"] == "private, no-store"
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before


async def test_nothing_may_change_and_a_confirmation_changes_nothing(
    draft: Draft, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有值會變也要問 (its answer is empty); it takes no confirmation itself."""
    await set_sampling(audit_db, draft.id, 1)

    assert _resets(await draft.impact([1], files=1, records=4)) == []
    refused = await draft.impact([1], files=1, records=4, acknowledgeResets=True)
    assert_error(refused, 422, "VALIDATION_FAILED")


async def test_other_choices_reset_what_they_always_did(
    draft: Draft, audit_db: AsyncSession
) -> None:
    """Scenario: 改任務類型後儲存要先確認影響; the count is the one after the change."""
    wider = {
        "categories": ["classification", "generation"],
        "outputTypes": ["single_label", "free_text"],
    }

    resets = _resets(await draft.impact([1, 2], files=1, records=993, **wider))

    assert resets == [{"setting": "samplingValue", "current": 1, "after": 180}]


async def test_the_columns_are_not_looked_at(draft: Draft, app: FastAPI) -> None:
    """The new files are not here, so a column that is nowhere is for the save to refuse."""
    roles = {"anything": "input", "more": "evidence"}
    with sent_statements(app.state.engine.sync_engine) as sent:
        response = await draft.impact([1], files=1, records=9, fieldRoles=roles, listTitle="more")

    assert response.status_code == 200, response.text
    impact = [each for each in sent if "dataset_import_batch" in each and "'columns'" in each]
    assert len(impact) == 1
    assert "'public'" not in " ".join(sent)


async def test_an_impact_that_is_out_of_date(draft: Draft, leader: Browser) -> None:
    """Scenario: 上傳之前就知道別人改過."""
    detail = await draft.detail()
    other = {**detail, "name": "Renamed"}
    kept = ("name", "categories", "inputType", "outputTypes", "fieldRoles", "threadFields")
    body = {name: other[name] for name in ("revision", "listTitle", *kept)}
    saved = await send(
        leader, "PUT", draft.path("task-basic-info"), {**body, "acknowledgeResets": False}
    )
    assert saved.status_code == 200, saved.text

    for revision in (detail["revision"], "not-a-revision"):
        stale = await draft.impact([1], files=1, records=2, revision=revision)
        assert_error(stale, 409, "TASK_SETTINGS_CONFLICT")


@pytest.mark.parametrize(
    ("kept", "new", "changes", "problems"),
    [
        ([], (0, 0, 0), {}, [("dataset", "dataset_required")]),
        ([1, 2], (0, 0, 0), {}, [("dataset", "dataset_unchanged")]),
        ([3], (1, 2, 9), {}, [("dataset.keptSources", "unknown_source")]),
        ([2, 1], (1, 2, 9), {}, [("dataset.keptSources", "unknown_source")]),
        ([1, 1], (1, 2, 9), {}, [("dataset.keptSources", "unknown_source")]),
        ([0], (1, 2, 9), {}, [("dataset.keptSources", "unknown_source")]),
        ([1], (1, 2, 9), {"rowSource": ["data"]}, [("rowSource", "row_source_fixed")]),
        ([], (1, 1, 9), {}, [("dataset", "too_few_records")]),
        ([1, 2], (9, 9, 9), {}, [("dataset", "too_many_files")]),
        ([1], (1, 199_998, 9), {}, [("dataset", "too_many_records")]),
        ([1], (1, 9, 400 * MB), {}, [("dataset", "total_too_large")]),
        ([1], (1, 9, 9), {"name": " "}, [("name", "blank")]),
        ([1], (1, 9, 9), {"listTitle": "x"}, [("listTitle", "list_title_column")]),
        ([1], (1, 9, 9), {"inputType": "item_pair"}, [("fieldRoles", "input_count_mismatch")]),
    ],
    ids=lambda value: None if isinstance(value, dict) else str(value)[:40],
)
async def test_what_can_be_told_without_the_files(
    draft: Draft,
    kept: list[int],
    new: tuple[int, int, int],
    changes: dict[str, Any],
    problems: list[tuple[str, str]],
) -> None:
    """Scenarios: 資料集至少要留一個; 檔案清單沒有改變; 繞過畫面換來源; 檔案數與合計大小."""
    assert problems_of(await draft.impact(kept, *new, **changes)) == problems


async def test_the_limits_are_exact(draft: Draft) -> None:
    """Scenario: 合起來剛好與超過上限; the kept file has 3 records."""
    dataset = await draft.dataset()
    room = 400 * MB - dataset["sources"][0]["byteSize"]

    assert (await draft.impact([1], 9, 199_997, room)).status_code == 200
    assert problems_of(await draft.impact([1], 1, 1, room + 1)) == [("dataset", "total_too_large")]
    # One record is enough next to a kept file, and other files may have another source.
    assert (await draft.impact([1], 1, 0)).status_code == 200
    assert (await draft.impact([], 1, 2, rowSource=["data"])).status_code == 200


async def test_a_draft_without_a_dataset(
    leader: Browser, audit_db: AsyncSession, app: FastAPI
) -> None:
    user: uuid.UUID = await user_id_of(audit_db, "leader@example.com")
    draft = Draft(leader, (await add_draft_without_dataset(audit_db, user)).id)

    assert _resets(await draft.impact([], files=1, records=1_000)) == [
        {"setting": "samplingValue", "current": 12, "after": 120}
    ]
    assert problems_of(await draft.impact([])) == [("dataset", "dataset_required")]
    assert problems_of(await draft.impact([1], 1, 2)) == [("dataset.keptSources", "unknown_source")]


async def test_the_impact_reads_the_sizes_and_not_the_names(draft: Draft, app: FastAPI) -> None:
    with sent_statements(app.state.engine.sync_engine) as sent:
        assert (await draft.impact([1], 1, 2)).status_code == 200
        basic = {**await draft.detail()}
        names = ("name", "categories", "inputType", "outputTypes", "fieldRoles", "threadFields")
        body = {name: basic[name] for name in ("revision", "listTitle", *names)}
        await send(draft.leader, "POST", impact_path(draft.id), body)

    sizes = [each for each in sent if "source_byte_size" in each]
    assert len(sizes) == 1
    assert not forbidden_statement(sizes[0], "createTaskDatasetImpact")
    for operation in ("updateTaskBasicInfo", "getTaskLabelPreview", "getTask"):
        assert forbidden_statement(sizes[0], operation)
    named = sizes[0].replace("source_byte_size", "source_name")
    assert forbidden_statement(named, "createTaskDatasetImpact")


async def test_an_input_type_and_files_together(leader: Browser) -> None:
    """The item count of a pair is checked with what is sent, not with what is stored."""
    rows = [{"a": "x", "b": "y"}] * 3
    draft = await create_draft(
        leader, [source_file(rows, public=["a", "b"])], fieldRoles={"a": "input", "b": "unused"}
    )

    pair = await draft.impact(
        [1],
        1,
        2,
        inputType="item_pair",
        fieldRoles={"a": "input", "b": "input"},
        threadFields=None,
    )

    assert pair.status_code == 200, pair.text
