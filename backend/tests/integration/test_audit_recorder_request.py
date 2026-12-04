"""Integration tests for ``AuditRecorder.record`` inside an API request (both tiers).

Covers spec ``audit-log`` "請求內寫入的紀錄帶該次請求的追蹤編號" and the API part of
"未登錄的動作或摘要欄位被拒絕": a rejected entry is a ``500 INTERNAL_ERROR`` whose
response and log carry none of the submitted values, and the business change is rolled
back by ``get_db``. No production endpoint records anything yet, so the tests add three
test-only probe routes to the harness app (as ``tests/probe.py`` does); nothing here is
registered by production code.

These tests need the function-scoped ``client``, so the schema reset is function-scoped
too and runs on entry and exit (design D8). The client depends on it, so the app's
engine is disposed before the exit reset.
"""

import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated

import httpx
import pytest
from fastapi import APIRouter, Depends, FastAPI, Request
from sqlalchemy import func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder, AuditValue
from app.core.audit_registry import AuditActionSpec, AuditFieldSpec, AuditRegistry
from app.core.db import get_db
from app.core.envelope import ok
from app.core.middleware import CORRELATION_ID_HEADER
from app.core.schemas import ApiResponse, ResponseModel
from app.main import create_api_router
from app.modules.account.models import User
from tests.integration.conftest import reset_audit_schema

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
CANARY_NOTE = "CANARY-audit-note-5d1c"
PROBE_PREFIX = "/api/v1/audit-probe"
RECORDER = AuditRecorder(
    registry=AuditRegistry(
        (
            AuditActionSpec(
                "sample.published",
                "sample",
                "change",
                "forbidden",
                (AuditFieldSpec("status", pii=False),),
            ),
        )
    ),
    clock=lambda: NOW,
)
ENTRIES: dict[str, tuple[str, dict[str, AuditValue]]] = {
    "recorded": ("sample.published", {"status": "published"}),
    "unregistered": ("sample.unknown", {"status": CANARY_NOTE}),
    "unknown-field": ("sample.published", {"status": "published", "note": CANARY_NOTE}),
}
"""The action and ``after`` each probe case submits; the canary must never come back."""


class AuditProbeData(ResponseModel):
    """The probe's success payload."""

    recorded: bool


audit_probe_router = APIRouter()


@audit_probe_router.post("/audit-probe/{case}/{user_id}")
async def audit_probe(
    case: str,
    user_id: uuid.UUID,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> ApiResponse[AuditProbeData]:
    """Rename the user, record the case's entry in the same transaction, then commit."""
    await session.execute(update(User).where(User.id == user_id).values(name="published"))
    action, after = ENTRIES[case]
    entry = AuditEntry(
        action=action,
        target_type="sample",
        target_id=str(user_id),
        actor=AuditActor.user(user_id, "user"),
        before={"status": "draft"},
        after=after,
    )
    event = RECORDER.record(session, entry)
    await session.commit()
    return ok(AuditProbeData(recorded=event is not None), request)


@pytest.fixture
async def audit_engine(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at head with an empty audit table; reset it on exit."""
    await reset_audit_schema(migrated_engine)
    try:
        yield migrated_engine
    finally:
        await reset_audit_schema(migrated_engine)


@pytest.fixture
async def audit_client(app: FastAPI, audit_engine: AsyncEngine) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the harness app with the audit probe mounted under ``/api/v1``."""
    api = create_api_router()
    api.include_router(audit_probe_router)
    app.include_router(api)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http


async def _new_user(engine: AsyncEngine) -> uuid.UUID:
    user_id = uuid.uuid4()
    row = {
        "id": user_id,
        "email": f"req-{user_id.hex[:12]}@example.test",
        "name": "draft",
        "role": "user",
        "is_active": True,
        "created_at": NOW,
        "updated_at": NOW,
    }
    async with engine.begin() as conn:
        await conn.execute(insert(User), [row])
    return user_id


async def _state(engine: AsyncEngine, user_id: uuid.UUID) -> tuple[str, int, list[str | None]]:
    async with engine.connect() as conn:
        name = (await conn.execute(select(User.name).where(User.id == user_id))).scalar_one()
        count = (await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one()
        request_ids = (
            await conn.execute(
                select(AuditEvent.request_id).where(AuditEvent.target_id == str(user_id))
            )
        ).scalars()
        return str(name), int(count), list(request_ids)


async def test_a_record_written_in_a_request_carries_its_correlation_id(
    audit_client: httpx.AsyncClient, audit_engine: AsyncEngine
) -> None:
    user_id = await _new_user(audit_engine)

    response = await audit_client.post(f"{PROBE_PREFIX}/recorded/{user_id}")

    assert response.status_code == 200
    assert response.json()["data"] == {"recorded": True}
    name, count, request_ids = await _state(audit_engine, user_id)
    assert (name, count) == ("published", 1)
    assert request_ids == [response.headers[CORRELATION_ID_HEADER]]


@pytest.mark.parametrize("case", ["unregistered", "unknown-field"])
async def test_a_rejected_entry_is_a_generic_500_and_changes_nothing(
    audit_client: httpx.AsyncClient,
    audit_engine: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
    case: str,
) -> None:
    user_id = await _new_user(audit_engine)

    with caplog.at_level(logging.ERROR):
        response = await audit_client.post(f"{PROBE_PREFIX}/{case}/{user_id}")

    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL_ERROR"
    assert CANARY_NOTE not in response.text
    assert "AuditEntryError" not in response.text
    assert CANARY_NOTE not in caplog.text
    assert "AuditEntryError" in caplog.text
    assert await _state(audit_engine, user_id) == ("draft", 0, [])
