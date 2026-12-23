"""Sending a creation with a dataset again (spec task-creation "同一次建立的重送"; runtime-config
"``DATASET_DIGEST_KEY`` 的來源依資料庫層而定").

What was sent is recognised by a keyed digest over the payload and every file's place, name,
size and content. The restart tests run on a Lite database of their own in both rounds, since
only that tier generates the key.
"""

import asyncio
import dataclasses
import secrets
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utc_now
from app.core.config import Settings
from app.core.db import create_engine
from app.main import create_app
from app.modules.dataset.classification import FileClassification
from app.modules.task.models import TaskCreationRequest
from tests.conftest import make_test_settings, run_alembic
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import add_draft_without_dataset
from tests.support.browser import Browser
from tests.support.lockout import FakeLoginFailureStore
from tests.support.profile import assert_error
from tests.support.registration import serve
from tests.support.task_create import (
    MARKDOWN,
    PDF,
    FilePart,
    form_parts,
    payload,
    row_counts,
    send_create,
    stored_files,
)
from tests.support.task_create_dataset import (
    dataset_counts,
    plain_file,
    problems_of,
    send_dataset,
)
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

OLD_FILES: list[FilePart] = [
    ("annotatorAttachments", "guide.pdf", PDF),
    ("annotatorAttachments", "notes.md", MARKDOWN),
]
OLD_DIGEST = "a3e3179a5dbe2b014b4183448a7db67dc9224dc1071c7d6f4daeb35b04f38a84"
"""What the build before datasets computed for ``payload()`` with ``OLD_FILES``."""


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


def _two_files() -> list[SourceFile]:
    rows = [{"text": row, "note": "n"} for row in (1, 2)]
    return [
        source_file(rows, public=["text", "note"], name=name, evidence=(f"{name}.md", text))
        for name, text in (("a.json", b"first"), ("b.json", b"second"))
    ]


def _changed(files: list[SourceFile], change: str) -> list[SourceFile]:
    first, second = files
    if change == "order":
        return [second, first]
    if change == "classification":
        kinds = FileClassification(public=("text",), other=("note",))
        return [dataclasses.replace(first, classification=kinds), second]
    if change == "content":
        return [dataclasses.replace(first, content=first.content + b" "), second]
    if change == "name":
        return [dataclasses.replace(first, name="c.json"), second]
    return [first, dataclasses.replace(second, evidence=("b.json.md", b"third"))]


async def test_the_same_dataset_again_returns_the_first_task(
    member: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 帶資料集的重送 (the same content)."""
    key = str(uuid.uuid4())
    first = await send_dataset(member, _two_files(), key=key)
    before = await dataset_counts(audit_db)

    again = await send_dataset(member, _two_files(), key=key)

    assert (first.status_code, again.status_code) == (201, 200), again.text
    assert again.json()["data"] == first.json()["data"]
    assert again.json()["data"]["datasetRecordCount"] == 4
    assert "Location" not in again.headers
    assert await dataset_counts(audit_db) == before


@pytest.mark.parametrize("change", ["order", "classification", "document", "content", "name"])
async def test_another_dataset_under_the_same_key_is_a_conflict(
    member: Browser, audit_db: AsyncSession, change: str
) -> None:
    """Scenario: 帶資料集的重送 (other content)."""
    key = str(uuid.uuid4())
    first = await send_dataset(member, _two_files(), key=key)
    before = await dataset_counts(audit_db)

    other = await send_dataset(member, _changed(_two_files(), change), key=key)

    assert_error(other, 409, "TASK_CREATE_CONFLICT")
    assert first.json()["data"]["taskId"] not in other.text
    assert await dataset_counts(audit_db) == before


async def test_leaving_the_dataset_out_is_other_content(member: Browser) -> None:
    key = str(uuid.uuid4())
    assert (await send_dataset(member, [plain_file()], key=key)).status_code == 201

    without = await send_create(member, payload(fieldRoles={"text": "input"}), key=key)

    assert_error(without, 409, "TASK_CREATE_CONFLICT")


async def test_a_creation_from_before_the_upgrade_is_recognised(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 更新前建好的任務重送仍認得; 升級前後的重送認得出來.

    The stored digest is the one the build before datasets wrote. The same content is a new
    creation under another key, and then it is refused.
    """
    key = uuid.uuid4()
    creator = await user_id_of(audit_db, "a@example.com")
    task = await add_draft_without_dataset(audit_db, creator)
    now = utc_now()
    record = TaskCreationRequest(
        id=uuid.uuid4(),
        user_id=creator,
        idempotency_key=key,
        request_digest=OLD_DIGEST,
        task_id=task.id,
        created_at=now,
        expires_at=now + timedelta(hours=24),
    )
    audit_db.add(record)
    await audit_db.commit()
    parts = form_parts(payload(), OLD_FILES)

    again = await send_create(member, parts=parts, key=str(key))
    new = await send_create(member, parts=parts)

    assert again.status_code == 200, again.text
    assert again.json()["data"] == {"taskId": str(task.id), "datasetRecordCount": None}
    assert problems_of(new) == [("payload.dataset", "incomplete_dataset")]
    counts = await row_counts(audit_db)
    assert (counts["task"], counts["task_creation_request"]) == (1, 1)
    assert stored_files(tmp_path / "uploads") == []


async def test_two_sends_at_once_make_one_dataset(member: Browser, audit_db: AsyncSession) -> None:
    for round_no in range(1, 11):
        key = str(uuid.uuid4())

        sent = await asyncio.gather(
            *(send_dataset(member, [plain_file()], key=key) for _ in range(2))
        )

        assert sorted(response.status_code for response in sent) == [200, 201]
        assert sent[0].json()["data"] == sent[1].json()["data"]
        counts = await dataset_counts(audit_db)
        assert counts["dataset"] == counts["audit_events"] == round_no
        assert (await row_counts(audit_db))["task"] == round_no


# --- after a restart -------------------------------------------------------------------


def _lite(tmp_path: Path, **changes: Any) -> Settings:
    return make_test_settings(tmp_path).model_copy(
        update={
            "database_url": None,
            "sqlite_path": (tmp_path / "lite" / "a.db").resolve(),
            "dataset_digest_key": None,
            **changes,
        }
    )


async def _create_on(
    settings: Settings, key: str, *, new_account: bool
) -> tuple[httpx.Response, Settings]:
    """Start the API, sign in, send the creation, and stop it again."""
    app = create_app(settings)
    store = FakeLoginFailureStore()
    app.state.login_failure_store = app.state.reauth_attempt_store = store
    app.state.email_change_limit_store = store
    engine = create_engine(settings)
    try:
        await run_alembic(engine, "upgrade", "head")
        async with serve(app) as http, async_sessionmaker(engine)() as db:
            if new_account:
                browser = await sign_in(http, db, "a@example.com")
            else:
                browser = Browser(http)
                assert (await browser.sign_in("a@example.com")).status_code == 201
            response = await send_dataset(browser, [plain_file()], key=key)
    finally:
        await engine.dispose()
    return response, app.state.settings


async def test_the_generated_key_survives_a_restart(tmp_path: Path) -> None:
    """Scenario: Lite 層自動產生並重用."""
    key = str(uuid.uuid4())

    first, before = await _create_on(_lite(tmp_path), key, new_account=True)
    stored = (tmp_path / "lite" / "dataset_digest_key").read_text(encoding="utf-8")
    again, after = await _create_on(_lite(tmp_path), key, new_account=False)

    assert (first.status_code, again.status_code) == (201, 200), again.text
    assert again.json()["data"] == first.json()["data"]
    for settings in (before, after):
        assert settings.dataset_digest_key == SecretStr(stored)


async def test_another_sign_in_secret_changes_no_digest(tmp_path: Path) -> None:
    """Scenario: 換登入的祕密不影響摘要."""
    key = str(uuid.uuid4())
    other = SecretStr(secrets.token_urlsafe(48))

    first, _ = await _create_on(_lite(tmp_path), key, new_account=True)
    again, _ = await _create_on(_lite(tmp_path, auth_secret=other), key, new_account=False)

    assert (first.status_code, again.status_code) == (201, 200), again.text
    assert again.json()["data"] == first.json()["data"]
