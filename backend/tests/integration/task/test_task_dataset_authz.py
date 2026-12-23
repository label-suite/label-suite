"""Who may read and replace a draft task's dataset.

Specs task-dataset-replacement "只有專案負責人能替草稿換檔" and dataset-editing-preview
"只有專案負責人在草稿讀得到已匯入的內容"; api-contract §誰、在什麼狀態、得到什麼.

The table is the same for the four endpoints: ``401``, one ``404`` without an effective role,
``403`` for every other role and for a leader without one of the cells, and only then ``409``
for a task past draft. A write is refused before a byte of its body is read. The file name, its
columns and its records carry canaries, so a refusal that says anything about them shows.
"""

import json
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.permissions import TaskRole
from app.modules.account.models import User
from app.modules.dataset.models import DatasetImportBatch
from app.modules.task.models import Task
from app.modules.task.statuses import TaskStatus
from tests.factories.datasets import source_file
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import Role, set_task_cell, sign_in, stored_task, user_id_of
from tests.support.task_settings import read_detail, set_status

pytestmark = pytest.mark.integration

NAME = "CANARY-FILE.json"
COLUMN = "CANARY-COLUMN"
EDIT, VIEW, CREATE = "task.detail.edit", "dataset.ingestion.view", "dataset.ingestion.create"
PAST_DRAFT: tuple[TaskStatus, ...] = (
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
)


@dataclass(frozen=True)
class Endpoint:
    """One of the four endpoints; ``granted`` is what ``_call`` gets past its authorization."""

    method: str
    path: str
    granted: int

    @property
    def writes(self) -> bool:
        return self.method != "GET"


READS = [
    Endpoint("GET", "task-dataset", 200),
    Endpoint("GET", "task-label-preview", 200),
]
WRITES = [
    Endpoint("PUT", "task-dataset", 422),
    Endpoint("POST", "task-dataset-impacts", 422),
]
"""A writing request is let through to its body, which ``_Body`` makes one that says nothing."""
ENDPOINTS = [*READS, *WRITES]


class _Body:
    """A body of a declared 400 MB that notes whether anyone read it."""

    def __init__(self) -> None:
        self.read = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        self.read += 1
        yield b"x"


@dataclass(frozen=True)
class Scene:
    """A draft with a marked dataset and its project leader."""

    client: httpx.AsyncClient
    db: AsyncSession
    leader: Browser
    task_id: uuid.UUID
    revision: str
    byte_size: int


@pytest.fixture
async def scene(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Scene:
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    records = [{"text": f"CANARY-VALUE {n}", COLUMN: "CANARY-VALUE"} for n in range(1, 4)]
    file = source_file(records, public=["text", COLUMN], name=NAME)
    created = await send_dataset(leader, [file])
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    revision = (await read_detail(leader, task_id))["revision"]
    return Scene(audit_client, audit_db, leader, task_id, revision, len(file.content))


async def _call(
    scene: Scene, browser: Browser, endpoint: Endpoint, task_id: object = None, **headers: str
) -> tuple[httpx.Response, int]:
    """Send one request and return the response and how often its body was read."""
    path = f"/api/v1/tasks/{task_id or scene.task_id}/{endpoint.path}"
    if not endpoint.writes:
        return await browser.request("GET", path), 0
    body = _Body()
    multipart = endpoint.method == "PUT"
    sent = {
        "Content-Type": "multipart/form-data; boundary=x" if multipart else "application/json",
        "Content-Length": str(400 * 1024 * 1024 if multipart else 1024),
        **({"X-Expected-Revision": scene.revision} if multipart else {}),
        **headers,
    }
    response = await browser.request(endpoint.method, path, csrf=True, content=body, headers=sent)
    return response, body.read


def _assert_refused(
    scene: Scene, answer: tuple[httpx.Response, int], status: int, code: str
) -> None:
    response, read = answer
    assert_error(response, status, code)
    assert read == 0
    said = response.text + str(response.headers)
    assert "CANARY" not in said
    assert str(scene.byte_size) not in json.dumps(response.json()["errors"])


async def _assert_granted(scene: Scene, browser: Browser, endpoint: Endpoint) -> None:
    """Assert that the request got past its authorization: a write is refused for its body."""
    response, read = await _call(scene, browser, endpoint)
    assert (response.status_code, read) == (endpoint.granted, int(endpoint.writes)), response.text
    if endpoint.writes:
        assert_error(response, 422, "VALIDATION_FAILED")


async def _binding(scene: Scene) -> uuid.UUID | None:
    return (await stored_task(scene.db, scene.task_id)).dataset_version_id


async def test_every_role_on_a_draft(scene: Scene, matrix_db: AsyncEngine) -> None:
    """Scenarios: 每一種角色讀已匯入的內容; 每一種角色換檔."""
    bound = await _binding(scene)
    lead: TaskRole = "project_leader"
    people: dict[str, tuple[tuple[TaskRole, ...], int]] = {
        "both": ((lead, "annotator"), 200),
        "leads-and-reviews": ((lead, "reviewer"), 200),
        "reviewer": (("reviewer",), 403),
        "annotator": (("annotator",), 403),
        "reviews-and-annotates": (("reviewer", "annotator"), 403),
        "outsider": ((), 404),
    }
    for name, (roles, status) in people.items():
        held = [Role(scene.task_id, role) for role in roles]
        browser = await sign_in(scene.client, scene.db, f"{name}@example.com", *held)
        for endpoint in ENDPOINTS:
            if status == 200:
                await _assert_granted(scene, browser, endpoint)
            else:
                code = "PERMISSION_DENIED" if status == 403 else "NOT_FOUND"
                _assert_refused(scene, await _call(scene, browser, endpoint), status, code)
    admin = await sign_in(scene.client, scene.db, "admin@example.com", system_role="super_admin")
    lapsed = [
        await sign_in(
            scene.client, scene.db, f"{state}@example.com", Role(scene.task_id, lead, state)
        )
        for state in ("invited", "disabled")
    ]
    for endpoint in ENDPOINTS:
        await _assert_granted(scene, scene.leader, endpoint)
        for browser in (admin, *lapsed):
            _assert_refused(scene, await _call(scene, browser, endpoint), 404, "NOT_FOUND")
        signed_out = await _call(scene, Browser(scene.client), endpoint)
        _assert_refused(scene, signed_out, 401, "AUTH_REQUIRED")
    assert await _binding(scene) == bound


async def test_nothing_once_the_account_is_switched_off(scene: Scene) -> None:
    """Scenarios: 每一種角色讀已匯入的內容; 每一種角色換檔 (a session from before)."""
    for endpoint in ENDPOINTS:
        await _assert_granted(scene, scene.leader, endpoint)
    bound = await _binding(scene)
    leader = update(User).where(User.email == "leader@example.com")
    await scene.db.execute(leader.values(is_active=False))
    await scene.db.commit()

    for endpoint in ENDPOINTS:
        refused = await _call(scene, scene.leader, endpoint)
        _assert_refused(scene, refused, 401, "AUTH_REQUIRED")
    assert await _binding(scene) == bound


async def test_a_task_that_cannot_be_seen_is_one_answer(scene: Scene) -> None:
    creator = await user_id_of(scene.db, "leader@example.com")
    archived = update(Task).where(Task.id == scene.task_id)
    await scene.db.execute(archived.values(archived_at=utc_now(), archived_by_user_id=creator))
    await scene.db.commit()

    for endpoint in ENDPOINTS:
        bodies = []
        for task_id in (scene.task_id, uuid.uuid4(), "not-a-uuid"):
            answer = await _call(scene, scene.leader, endpoint, task_id)
            _assert_refused(scene, answer, 404, "NOT_FOUND")
            body = answer[0].json()
            bodies.append({k: v for k, v in body.items() if k not in ("traceId", "timestamp")})
        assert bodies[0] == bodies[1] == bodies[2]


@pytest.mark.parametrize("status", PAST_DRAFT)
async def test_nothing_once_the_task_left_draft(scene: Scene, status: TaskStatus) -> None:
    """Scenarios: 離開草稿後讀不到; 離開草稿後不能換檔."""
    reviewer = await sign_in(
        scene.client, scene.db, "r@example.com", Role(scene.task_id, "reviewer")
    )
    bound = await _binding(scene)
    await set_status(scene.db, scene.task_id, status)

    for endpoint in ENDPOINTS:
        _assert_refused(scene, await _call(scene, scene.leader, endpoint), 409, "TASK_NOT_DRAFT")
        _assert_refused(scene, await _call(scene, reviewer, endpoint), 403, "PERMISSION_DENIED")
    assert await _binding(scene) == bound


@pytest.mark.parametrize("status", ["draft", "dry_run_in_progress"])
@pytest.mark.parametrize("cell", [EDIT, VIEW, CREATE])
async def test_a_leader_without_one_of_the_cells(
    scene: Scene, matrix_db: AsyncEngine, cell: str, status: TaskStatus
) -> None:
    """Scenarios: 三格少一格就不能換檔; 只關掉編輯任務設定那一格; 檢視資料集的那一格被關掉."""
    await set_task_cell(matrix_db, "project_leader", cell, False)
    await set_status(scene.db, scene.task_id, status)

    for endpoint in WRITES:
        refused = await _call(scene, scene.leader, endpoint)
        _assert_refused(scene, refused, 403, "PERMISSION_DENIED")
    for endpoint in READS:
        if cell != CREATE:
            refused = await _call(scene, scene.leader, endpoint)
            _assert_refused(scene, refused, 403, "PERMISSION_DENIED")
        elif status == "draft":
            await _assert_granted(scene, scene.leader, endpoint)
        else:
            refused = await _call(scene, scene.leader, endpoint)
            _assert_refused(scene, refused, 409, "TASK_NOT_DRAFT")
    settings = await read_detail(scene.leader, scene.task_id)
    assert settings["totalItemCount"] == 3


async def test_the_expected_revision_is_checked_before_the_files_are_received(
    scene: Scene,
) -> None:
    """Scenario: 收檔案之前就知道過時."""
    put = WRITES[0]
    path = f"/api/v1/tasks/{scene.task_id}/{put.path}"
    body = _Body()

    missing = await scene.leader.request("PUT", path, csrf=True, content=body)

    error = assert_error(missing, 422, "VALIDATION_FAILED")
    assert [(e["location"], e["field"], e["code"]) for e in error["errors"]] == [
        ("header", "X-Expected-Revision", "missing")
    ]
    assert body.read == 0
    for stale in ("not-a-revision", "2026-01-01T00:00:00.000000Z"):
        answer = await _call(scene, scene.leader, put, **{"X-Expected-Revision": stale})
        _assert_refused(scene, answer, 409, "TASK_SETTINGS_CONFLICT")
    too_long, read = await _call(scene, scene.leader, put, **{"X-Expected-Revision": "x" * 65})
    assert (too_long.status_code, read) == (422, 0)


async def test_a_write_without_the_csrf_header_is_refused_before_the_route(scene: Scene) -> None:
    for endpoint in WRITES:
        path = f"/api/v1/tasks/{scene.task_id}/{endpoint.path}"
        assert_error(await scene.leader.request(endpoint.method, path), 403, "CSRF_FAILED")


async def test_the_file_name_is_stored(scene: Scene) -> None:
    """The canary of the refusals is really there to be told."""
    names = (await scene.db.scalars(select(DatasetImportBatch.source_name))).all()
    assert list(names) == [NAME]
