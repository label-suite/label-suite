"""Another project leader replaces the files while they are read, and the old version goes (#1295).

Spec dataset-version "刪掉的資料讀不到". Each request stands between two of its statements while the
files are replaced and the content of the first version is deleted on other connections. Who only
reads gets the new version; a save and what asks for its effects say that the settings changed.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.service import DatasetVersionGoneError, whole_version
from app.modules.task.service.dataset_rereading import reread_when_replaced
from tests.factories.datasets import source_file
from tests.support.dataset_change import Draft, create_draft
from tests.support.pause import read_during
from tests.support.publications import ReadyTask, add_team, published
from tests.support.search_texts import prepare_search_texts
from tests.support.task_create_dataset import plain_file, send_dataset
from tests.support.task_list import sign_in, stored_task
from tests.support.task_settings import basic_info_path, impact_path
from tests.support.version_removal import Removals, Version, removals, versions_of

pytestmark = pytest.mark.integration

OLD = "CANARY-FIRST-VERSION"
RECORDS = "FROM dataset_item"
FILES = "FROM dataset_import_batch"


@pytest.fixture
async def worker(audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[Removals]:
    with removals(tmp_path) as running:
        yield running


@dataclass
class Scene:
    """A draft with its first version, and what happens to it while a request is read."""

    app: FastAPI
    db: AsyncSession
    draft: Draft
    worker: Removals
    first: Version

    async def replace(self) -> None:
        """Replace the files and delete the content of the version before."""
        response = await self.draft.replace([], [plain_file(5)])
        assert response.status_code == 200, response.text
        assert (await self.worker.remove(self.first.id)).result == "deleted"

    async def replace_and_publish(self) -> None:
        """And then publish the first round, which only a draft can be edited before."""
        await self.replace()
        await prepare_search_texts(self.db, self.draft.id)
        team, roster = await add_team(self.db, self.draft.id, annotators=2, reviewers=1, arbiters=1)
        await published(ReadyTask(self.draft.id, self.draft.leader, team, roster))

    async def during[T](
        self,
        before: str,
        reading: Awaitable[T],
        change: Callable[[], Awaitable[object]] | None = None,
    ) -> T:
        """Do the change before the first statement of the request that holds ``before``."""

        async def read() -> T:
            return await reading

        engine = self.app.state.engine.sync_engine
        return await read_during(engine, before, read(), change or self.replace)


@pytest.fixture
async def scene(
    audit_client: httpx.AsyncClient, app: FastAPI, audit_db: AsyncSession, worker: Removals
) -> Scene:
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    records = [{"text": f"{OLD} {row}"} for row in range(1, 4)]
    draft = await create_draft(leader, [source_file(records, public=["text"])])
    [first] = await versions_of(audit_db, draft.id)
    return Scene(app, audit_db, draft, worker, first)


def _read(scene: Scene, name: str) -> Awaitable[httpx.Response]:
    return scene.draft.leader.request("GET", scene.draft.path(name))


# --- 只讀的請求 ---------------------------------------------------------------------------


@pytest.mark.parametrize("before", [FILES, RECORDS])
async def test_the_label_preview_reads_the_new_version(scene: Scene, before: str) -> None:
    """Scenario: 讀到一半換了版本就讀新的: it never says that there is no record."""
    response = await scene.during(before, _read(scene, "task-label-preview"))

    assert response.status_code == 200, response.text
    record = response.json()["data"]["record"]
    assert record is not None
    assert "text 1" in record["content"]
    assert OLD not in response.text


@pytest.mark.parametrize("before", [FILES, RECORDS])
async def test_editing_reads_the_new_version(scene: Scene, before: str) -> None:
    """Scenario: 讀到一半換了版本就讀新的."""
    response = await scene.during(before, _read(scene, "task-dataset"))

    assert response.status_code == 200, response.text
    dataset = response.json()["data"]["dataset"]
    counts = [source["itemCount"] for source in dataset["sources"]]
    assert (dataset["versionNo"], counts) == (2, [5])
    assert dataset["records"]
    assert OLD not in response.text


async def test_the_lineage_reads_the_new_version(scene: Scene) -> None:
    """Scenario: 讀到一半換了版本就讀新的."""
    response = await scene.during(FILES, _read(scene, "task-dataset-lineage"))

    assert response.status_code == 200, response.text
    version = response.json()["data"]["version"]
    assert (version["versionNo"], version["itemCount"]) == (2, 5)
    assert len(version["sources"]) == 1


@pytest.mark.parametrize(("name", "total"), [("task-overview", 3), ("task-settings-detail", 5)])
async def test_the_total_is_never_nothing(scene: Scene, name: str, total: int) -> None:
    """Scenario: 概覽與設定不寫零筆; which version it is was read, what it holds was not.

    The overview reads everything from one moment, the one before the change; the settings read
    the new version.
    """
    response = await scene.during("missing_answer_count >", _read(scene, name))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["totalItemCount"] == total
    assert "dataset_not_ready" not in response.text


async def test_a_repeated_creation_counts_the_new_version(
    scene: Scene, audit_db: AsyncSession
) -> None:
    """Scenario: 讀到一半換了版本就讀新的, for a creation that is sent a second time."""
    files, key = [plain_file(3)], "0d9f6c1e-1295-4000-8000-000000000001"
    created = await send_dataset(scene.draft.leader, files, key=key)
    task_id = created.json()["data"]["taskId"]
    scene.draft = Draft(scene.draft.leader, (await stored_task(audit_db, uuid.UUID(task_id))).id)
    [scene.first] = await versions_of(audit_db, scene.draft.id)

    again = await scene.during(
        "sum(dataset_import_batch.item_count)", send_dataset(scene.draft.leader, files, key=key)
    )

    assert (created.status_code, again.status_code) == (201, 200), again.text
    assert again.json()["data"]["datasetRecordCount"] == 5


# --- 儲存與試算 ---------------------------------------------------------------------------


async def _basic_info(scene: Scene) -> dict[str, Any]:
    revision, body = await scene.draft.section(name="Renamed")
    del body["rowSource"]
    return {"revision": revision, **body}


async def _change(scene: Scene) -> Awaitable[httpx.Response]:
    return scene.draft.send(*await scene.draft.request([1], [plain_file(2)]))


async def _impact(scene: Scene) -> Awaitable[httpx.Response]:
    revision, body = await scene.draft.section()
    change = {"keptSources": [1], "newFileCount": 0, "newRecordCount": 0, "newByteSize": 0}
    sent = {"revision": revision, **body, "dataset": change}
    return scene.draft.leader.request(
        "POST", scene.draft.path("task-dataset-impacts"), csrf=True, json=sent
    )


async def _save_info(scene: Scene) -> Awaitable[httpx.Response]:
    sent = {**await _basic_info(scene), "acknowledgeResets": True}
    path = basic_info_path(scene.draft.id)
    return scene.draft.leader.request("PUT", path, csrf=True, json=sent)


async def _info_impact(scene: Scene) -> Awaitable[httpx.Response]:
    path, sent = impact_path(scene.draft.id), await _basic_info(scene)
    return scene.draft.leader.request("POST", path, csrf=True, json=sent)


type Asking = Callable[[Scene], Awaitable[Awaitable[httpx.Response]]]
SAVES: dict[str, Asking] = {"the files": _change, "the basic info": _save_info}
IMPACTS: dict[str, Asking] = {
    "what other files reset": _impact,
    "what other info resets": _info_impact,
}


@pytest.mark.parametrize("asking", [*SAVES.values(), *IMPACTS.values()], ids=[*SAVES, *IMPACTS])
async def test_a_save_says_that_the_settings_changed(scene: Scene, asking: Asking) -> None:
    """Scenario: 儲存與試算時版本已經換掉."""
    response = await scene.during(FILES, await asking(scene))

    await _refused(scene, response, "TASK_SETTINGS_CONFLICT")
    states = [each.state for each in await versions_of(scene.db, scene.draft.id)]
    assert states == ["content_deleted", "sealed"]


@pytest.mark.parametrize("asking", SAVES.values(), ids=SAVES)
async def test_a_save_after_a_publication_says_that(scene: Scene, asking: Asking) -> None:
    """Scenario: 儲存與試算時版本已經換掉, and the task was published as well."""
    sent = await asking(scene)

    response = await scene.during(FILES, sent, scene.replace_and_publish)

    await _refused(scene, response, "TASK_NOT_DRAFT")


async def _refused(scene: Scene, response: httpx.Response, code: str) -> None:
    body = response.json()
    assert (response.status_code, body["code"]) == (409, code), response.text
    assert (body["data"], body["errors"]) == (None, None)
    assert OLD not in response.text
    assert str(scene.first.id) not in response.text


# --- 不會一直重讀 -------------------------------------------------------------------------


async def test_a_version_that_is_gone_twice_is_a_fault(scene: Scene) -> None:
    """A task is only bound to later versions, so this would be a bug and never ends otherwise."""
    await scene.replace()
    reads = []

    async def read() -> None:
        reads.append(1)
        async with whole_version(scene.db, scene.first.id):
            pass

    with pytest.raises(DatasetVersionGoneError):
        await reread_when_replaced(read)

    assert len(reads) == 2


async def test_a_failure_of_a_version_that_is_still_there_stays_what_it_is(scene: Scene) -> None:
    with pytest.raises(KeyError):
        async with whole_version(scene.db, scene.first.id):
            raise KeyError("something else")
