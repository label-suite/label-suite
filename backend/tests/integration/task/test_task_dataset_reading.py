"""``GET /api/v1/tasks/{taskId}/task-dataset``: what the editing of a draft reads of its imported
files (spec dataset-editing-preview; api-contract §getTaskDataset).

Every dataset is made through ``createTask``. What must not be told carries a canary, so a
response that gives it away shows. Who may read at all is in ``test_task_dataset_authz.py``.
"""

import asyncio
import json
import uuid
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.dataset.service import MAX_CONCURRENT_SCANS
from app.modules.dataset.service.sealing import DatasetSealingService
from app.modules.task.models import Task
from tests.factories.datasets import (
    CANARIES,
    DIGEST_KEY,
    SourceFile,
    import_context,
    source_file,
)
from tests.factories.tasks import add_membership, add_task
from tests.support.bound_dataset import write_dataset
from tests.support.browser import Browser
from tests.support.dataset_drafts import draft_service
from tests.support.leak_calls import CALLS, operations
from tests.support.leak_scan import FILE_NAME, Scan, marked_file, sent_statements
from tests.support.leak_scene import DOCUMENT, target_of
from tests.support.publications import ReadyTask, add_team
from tests.support.task_create import PDF
from tests.support.task_create_dataset import canary_request, send_dataset
from tests.support.task_list import Role, add_creator, sign_in, stored_task, user_id_of

pytestmark = pytest.mark.integration

COLUMN_KEYS = {
    "name",
    "types",
    "presentCount",
    "missingCount",
    "emptyListCount",
    "missingRecords",
}


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _created(leader: Browser, files: Sequence[SourceFile], **fields: Any) -> uuid.UUID:
    response = await send_dataset(leader, files, **fields)
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["data"]["taskId"])


async def _read(browser: Browser, task_id: uuid.UUID, **options: Any) -> httpx.Response:
    response = await browser.request("GET", f"/api/v1/tasks/{task_id}/task-dataset", **options)
    assert response.status_code == 200, response.text
    return response


async def _dataset(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    dataset: dict[str, Any] = (await _read(browser, task_id)).json()["data"]["dataset"]
    return dataset


def _names(dataset: dict[str, Any]) -> list[str]:
    return [column["name"] for column in dataset["columns"]]


async def test_the_files_and_the_first_records(leader: Browser) -> None:
    rows = [{"id": n, "text": f"text {n}"} for n in range(1, 6)]
    files = [
        source_file(rows[:1], public=["id", "text"], name="one.json"),
        source_file(b"[]", name="empty.json"),
        source_file(rows[1:], public=["text", "id"], name="two.json"),
    ]
    task_id = await _created(leader, files)

    response = await _read(leader, task_id)

    assert response.headers["Cache-Control"] == "private, no-store"
    assert set(response.json()["data"]) == {"dataset"}
    dataset = response.json()["data"]["dataset"]
    assert (dataset["versionNo"], dataset["itemCount"], dataset["rowSource"]) == (1, 5, [])
    assert dataset["sources"] == [
        {"ordinal": 1, "name": "one.json", "byteSize": len(files[0].content), "itemCount": 1},
        {"ordinal": 2, "name": "empty.json", "byteSize": 2, "itemCount": 0},
        {"ordinal": 3, "name": "two.json", "byteSize": len(files[2].content), "itemCount": 4},
    ]
    assert dataset["columns"] == [
        {
            "name": name,
            "types": [kind],
            "presentCount": 5,
            "missingCount": 0,
            "emptyListCount": 0,
            "missingRecords": [],
        }
        for name, kind in (("id", "number"), ("text", "string"))
    ]
    assert [
        (r["sourceOrdinal"], r["rowNo"], json.loads(r["content"])) for r in dataset["records"]
    ] == [(1, 1, rows[0]), (3, 1, rows[1]), (3, 2, rows[2])]
    shape = {"columns": [{"name": "id", "fields": None}, {"name": "text", "fields": None}]}
    assert dataset["threadShapes"] == [shape] * 5


async def test_a_nested_record_source_is_told_as_stored(leader: Browser) -> None:
    content = json.dumps({"data": [[{"text": "a"}, {"text": "b"}]]}).encode()
    file = source_file(content, public=["text"])

    dataset = await _dataset(leader, await _created(leader, [file], rowSource=["data", 0]))

    assert dataset["rowSource"] == ["data", 0]


async def test_a_protected_column_is_not_in_the_answer(leader: Browser) -> None:
    """Scenario: 受保護的欄位不在回應裡."""
    label, split, member = "CANARY-label", "CANARY-split", "CANARY-member"
    rows = [
        {"id": n, "text": "t", label: "CANARY", split: "test", member: "CANARY"} for n in (1, 2)
    ]
    kinds: dict[str, Any] = {
        "public": ["id", "text"],
        "answer": [label],
        "split": [split],
        "other": [member],
    }
    task_id = await _created(leader, [source_file(rows, **kinds)] * 2)

    response = await _read(leader, task_id)

    assert "CANARY" not in response.text + str(response.headers)
    dataset = response.json()["data"]["dataset"]
    assert set(dataset) == {
        "versionNo",
        "itemCount",
        "rowSource",
        "sources",
        "columns",
        "records",
        "threadShapes",
    }
    assert _names(dataset) == ["id", "text"]
    assert all(set(column) == COLUMN_KEYS for column in dataset["columns"])
    assert all(set(json.loads(r["content"])) == {"id", "text"} for r in dataset["records"])


async def test_a_column_one_file_protects_is_left_out(leader: Browser) -> None:
    """Scenario: 一個檔案公開而另一個受保護."""
    rows = [{"text": "t", "note": "CANARY"}, {"text": "u", "note": "CANARY"}]
    first = source_file(rows, public=["text", "note"])
    second = source_file(rows, public=["text"], other=["note"])

    response = await _read(leader, await _created(leader, [first, second]))

    assert "note" not in response.text and "CANARY" not in response.text
    assert _names(response.json()["data"]["dataset"]) == ["text"]


@pytest.mark.parametrize(("kind", "told"), [("public", "c-042"), ("other", None)])
async def test_a_missing_value_is_pointed_at(leader: Browser, kind: str, told: str | None) -> None:
    """Scenario: 受保護的 id 不當缺值的指路."""
    rows: list[dict[str, Any]] = [
        {"id": f"c-{n:03}", "text": "t", "channel": "app"} for n in range(1, 61)
    ]
    rows[41]["channel"] = "  "
    kinds = {"public": ["text", "channel"], "other": []}
    kinds[kind] = ["id", *kinds[kind]]

    dataset = await _dataset(leader, await _created(leader, [source_file(rows, **kinds)]))

    [channel] = [column for column in dataset["columns"] if column["name"] == "channel"]
    assert channel["missingRecords"] == [
        {"sourceOrdinal": 1, "rowNo": 42, "recordId": told, "isEmptyList": False}
    ]


async def test_a_dataset_without_a_public_column(leader: Browser, audit_db: AsyncSession) -> None:
    """Scenario: 沒有任何欄位可公開.

    ``createTask`` needs a public input, so the task gets such a version from the service.
    """
    task_id = await _created(leader, [source_file([{"text": "a"}] * 2, public=["text"])])
    hidden = source_file([{"CANARY": "CANARY"}] * 2, other=["CANARY"])
    leader_id = await user_id_of(audit_db, "leader@example.com")
    bound = await write_dataset(audit_db, leader_id, files=[hidden])
    await audit_db.execute(
        update(Task).where(Task.id == task_id).values(dataset_version_id=bound.version_id)
    )
    await audit_db.commit()

    response = await _read(leader, task_id)

    dataset = response.json()["data"]["dataset"]
    assert "CANARY" not in response.text
    assert (dataset["columns"], dataset["itemCount"]) == ([], 2)
    assert [record["content"] for record in dataset["records"]] == ["{}", "{}"]
    assert dataset["threadShapes"] == [{"columns": []}] * 2


async def test_nothing_reaches_the_fourth_record(leader: Browser) -> None:
    """Scenario: 帶參數也只有前三筆."""
    rows = [{"text": "CANARY-ROW4" if n == 4 else f"text {n}"} for n in range(1, 6)]
    task_id = await _created(leader, [source_file(rows, public=["text"])])

    answers = [
        await _read(leader, task_id, **options)
        for options in (
            {},
            {"params": {"page": 2}},
            {"params": {"limit": 100}},
            {"headers": {"Range": "bytes=0-10"}},
        )
    ]

    first = answers[0].json()["data"]
    assert len(first["dataset"]["records"]) == 3
    assert all(answer.json()["data"] == first for answer in answers)
    assert all("CANARY-ROW4" not in answer.text for answer in answers)


async def test_a_number_keeps_its_own_writing(leader: Browser) -> None:
    """Scenario: 數字保留原本的寫法."""
    content = b'[{"text":"a","price":1.10,"serial" : 12345678901234567890},{"text":"b","price":1}]'

    dataset = await _dataset(
        leader, await _created(leader, [source_file(content, public=["text", "price", "serial"])])
    )

    assert dataset["records"][0]["content"] == (
        '{"text":"a","price":1.10,"serial" : 12345678901234567890}'
    )


async def test_an_older_version_cannot_be_seen(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 看不到舊版本.

    ``updateTaskDataset`` is not finished yet, so the successor is made by the services.
    """
    old = source_file([{"text": "CANARY"}] * 2, public=["text"], name="CANARY.json")
    kept = source_file([{"text": "kept"}] * 2, public=["text"], name="kept.json")
    task_id = await _created(leader, [old, kept])
    base = (await stored_task(audit_db, task_id)).dataset_version_id
    assert base is not None
    context = import_context(await user_id_of(audit_db, "leader@example.com"), task_id=task_id)
    successor = await draft_service(tmp_path / "uploads").open_successor(
        audit_db, base, [2], None, None, context
    )
    await DatasetSealingService(DIGEST_KEY).seal(audit_db, successor, context.for_sealing())
    await audit_db.execute(
        update(Task).where(Task.id == task_id).values(dataset_version_id=successor)
    )
    await audit_db.commit()

    response = await _read(leader, task_id)

    dataset = response.json()["data"]["dataset"]
    assert (dataset["versionNo"], dataset["itemCount"]) == (2, 2)
    assert [(source["ordinal"], source["name"]) for source in dataset["sources"]] == [
        (1, "kept.json")
    ]
    assert "CANARY" not in response.text


async def test_the_missing_values_of_all_records_are_counted(leader: Browser) -> None:
    """Scenario: 缺值不在前三筆也算得到."""
    rows = [{"text": "t", "channel": "" if n == 900 else "app"} for n in range(1, 1_199)]

    dataset = await _dataset(
        leader, await _created(leader, [source_file(rows, public=["text", "channel"])])
    )

    assert dataset["columns"][1] == {
        "name": "channel",
        "types": ["string"],
        "presentCount": 1_197,
        "missingCount": 1,
        "emptyListCount": 0,
        "missingRecords": [
            {"sourceOrdinal": 1, "rowNo": 900, "recordId": None, "isEmptyList": False}
        ],
    }


async def test_a_conversation_is_described_without_its_words(leader: Browser) -> None:
    """Scenario: 偵測得到但讀不到內容."""
    rows = [
        {"text": "t", "turns": [{"text": "CANARY-TURN" if n == 5 else "hello", "speaker": "A"}]}
        for n in range(1, 26)
    ]

    response = await _read(
        leader, await _created(leader, [source_file(rows, public=["text", "turns"])])
    )

    shapes = response.json()["data"]["dataset"]["threadShapes"]
    assert len(shapes) == 20
    every = {"isText": True, "isTurnId": True, "isScalar": True, "isFilled": True}
    assert shapes[4]["columns"][1] == {
        "name": "turns",
        "fields": [{"name": "text", **every}, {"name": "speaker", **every}],
    }
    assert "CANARY-TURN" not in response.text


async def test_a_task_without_a_dataset(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有資料集的草稿 (this endpoint)."""
    task = await add_task(audit_db, created_by=await add_creator(audit_db))
    leader = await sign_in(audit_client, audit_db, "l@example.com", Role(task.id, "project_leader"))

    assert (await _read(leader, task.id)).json()["data"] == {"dataset": None}


# --- 誰還讀得到 --------------------------------------------------------------------------


async def test_a_leader_who_also_annotates_reads_the_same(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 兼任前後相同."""
    files, roles = canary_request(4)
    task_id = await _created(leader, files, fieldRoles=roles)
    paths = [f"/api/v1/tasks/{task_id}/{name}" for name in ("task-dataset", "task-label-preview")]

    before = [await leader.request("GET", path) for path in paths]
    user = await user_id_of(audit_db, "leader@example.com")
    await add_membership(audit_db, task_id=task_id, user_id=user, task_role="annotator")
    after = [await leader.request("GET", path) for path in paths]

    roles_now = await leader.request("GET", f"/api/v1/tasks/{task_id}")
    assert roles_now.json()["data"]["viewer"]["roles"] == ["project_leader", "annotator"]
    for first, second in zip(before, after, strict=True):
        assert first.status_code == second.status_code == 200
        assert first.json()["data"] == second.json()["data"]
        assert "CANARY" not in second.text
        for word in ("answer", "split", "test"):
            assert word not in second.text.casefold()


async def test_no_other_operation_tells_the_name_or_size_of_a_file(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession, leader: Browser
) -> None:
    """Scenarios: 檔名與大小只有負責人編輯時讀得到; 沒有其他端點回檔名 (the platform half of
    05-03-S68). The operations from the publication on are in ``test_dataset_leak_scan.py``."""
    marked = marked_file(5)
    size = 7_654_321
    file = replace(marked, content=marked.content + b" " * (size - len(marked.content)))
    unused = [CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")]
    task_id = await _created(
        leader,
        [file],
        fieldRoles={"text": "input", **dict.fromkeys(unused, "unused")},
        attachments=[("annotatorAttachments", "guide.pdf", PDF)],
    )
    team, roster = await add_team(audit_db, task_id, annotators=3, reviewers=1, arbiters=1)
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    names = list(CALLS)[: list(CALLS).index("createTaskPublication")]
    people: dict[str, tuple[TaskRole, ...]] = {
        "outsider": (),
        "annotator": ("annotator",),
        "reviewer": ("reviewer",),
        "second-leader": ("project_leader",),
    }

    for person, held in people.items():
        email = f"{person}@example.com"
        caller = await sign_in(
            audit_client, audit_db, email, *(Role(task_id, role) for role in held)
        )
        task = ReadyTask(task_id, leader, team, roster)
        target = await target_of(audit_db, task, email, owner_email="leader@example.com")
        scan = Scan(caller, audit_db, app.state.engine.sync_engine)
        told = set()
        for name in names:
            body = await scan.call(known[name], target, await CALLS[name](target))
            if FILE_NAME in body or str(size) in body:
                told.add(name)

        assert scan.leaks == []
        assert told == ({"getTaskDataset"} if held == ("project_leader",) else set())


# --- 掃描用自己的名額 -------------------------------------------------------------------


async def test_a_scan_does_not_wait_for_the_imports(app: FastAPI, leader: Browser) -> None:
    """The places of the imports are all taken, and the read is done all the same (D15)."""
    task_id = await _created(leader, [source_file([{"text": "a"}] * 2, public=["text"])])
    imports = app.state.dataset_import_service._readers  # noqa: SLF001 - the limiter is the point
    holders = [object() for _ in range(int(imports.total_tokens))]
    for holder in holders:
        await imports.acquire_on_behalf_of(holder)
    try:
        dataset = await asyncio.wait_for(_dataset(leader, task_id), timeout=20)
    finally:
        for holder in holders:
            imports.release_on_behalf_of(holder)

    assert dataset["itemCount"] == 2


async def test_a_waiting_scan_holds_no_connection(app: FastAPI, leader: Browser) -> None:
    task_id = await _created(leader, [source_file([{"text": "a"}] * 2, public=["text"])])
    scans = app.state.dataset_scan_limiter
    assert int(scans.total_tokens) == MAX_CONCURRENT_SCANS == 2
    pool = app.state.engine.pool
    idle = pool.checkedout()
    holders = [object(), object()]
    for holder in holders:
        await scans.acquire_on_behalf_of(holder)

    waiting = asyncio.create_task(_dataset(leader, task_id))
    try:
        async with asyncio.timeout(20):
            while scans.statistics().tasks_waiting == 0:  # noqa: ASYNC110 - no event to await
                await asyncio.sleep(0.01)
        assert pool.checkedout() == idle
        assert not waiting.done()
    finally:
        for holder in holders:
            scans.release_on_behalf_of(holder)

    assert (await asyncio.wait_for(waiting, timeout=20))["itemCount"] == 2
    assert scans.borrowed_tokens == 0


async def test_only_the_public_half_is_read(app: FastAPI, leader: Browser) -> None:
    rows = [{"text": "t", "label": "x"}] * 2
    task_id = await _created(leader, [source_file(rows, public=["text"], answer=["label"])])

    with sent_statements(app.state.engine.sync_engine) as sent:
        await _read(leader, task_id)

    batches = [each for each in sent if "dataset_import_batch" in each]
    assert batches
    for word in (
        "dataset_item_private",
        "missing_answer",
        "content_digests",
        "source_ref",
        "review_",
        "digest_salt",
    ):
        assert not any(word in each for each in sent), word
    assert not any(each.startswith(("INSERT", "UPDATE", "DELETE")) for each in sent)
