"""Throughput of the daily audit personal-data clearing (design D11, system-design T2).

10,000 records written more than 13 months ago, each holding a name and an Email, are
cleared by one ``run()`` with the default ``AuditRetentionPolicy`` (batches of 500, a
240-second budget) and the real clock, on both tiers. The rows are inserted with one
Core ``INSERT`` in the fixture, so ``pytest --durations=0`` reports the ``call`` phase as
the run itself. The timing is recorded for acceptance; a run far slower than one second
per batch is a finding, not a reason to change the batch size here.
"""

import time
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, insert, select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import AuditEvent
from app.core.audit_retention import AuditPersonalDataPurge, AuditRetentionOutcome
from app.core.clock import months_before
from app.core.config import DatabaseSettings
from app.core.worker_db import WorkerDatabase
from tests.conftest import make_test_database_settings
from tests.integration.conftest import reset_audit_schema

pytestmark = pytest.mark.integration

RECORDS = 10_000
SUMMARY = {
    "changes": {"email": {"from": None, "to": None}, "name": {"from": None, "to": None}},
    "details": {},
    "pii": {"changes": {"email": ["from", "to"], "name": ["from", "to"]}, "details": []},
}


def _values(n: int) -> dict[str, object]:
    return {
        "changes": {
            "email": {"from": f"user{n}@example.com", "to": f"user{n}.new@example.com"},
            "name": {"from": f"User {n}", "to": f"User {n} New"},
        },
        "details": {},
    }


@pytest.fixture
async def due_records(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the engine with ``RECORDS`` due records holding personal data; reset on exit."""
    await reset_audit_schema(db_engine)
    try:
        oldest = months_before(datetime.now(UTC), 14)
        rows = [
            {
                "actor_user_id": None,
                "actor_role": "system",
                "action": "user.updated",
                "target_type": "user",
                "target_id": uuid.uuid4().hex,
                "payload_summary": SUMMARY,
                "pii_values": _values(n),
                "occurred_at": oldest + timedelta(seconds=n),
            }
            for n in range(RECORDS)
        ]
        async with db_engine.begin() as conn:
            await conn.execute(insert(AuditEvent), rows)
        yield db_engine
    finally:
        await reset_audit_schema(db_engine)


@pytest.fixture
def worker_database(tmp_path: Path, due_records: AsyncEngine) -> Iterator[WorkerDatabase]:
    """A worker database on the same database, disposed before the exit reset."""
    settings: DatabaseSettings = make_test_database_settings(tmp_path)
    database = WorkerDatabase(settings)
    try:
        yield database
    finally:
        database.dispose()


async def test_ten_thousand_due_records_are_cleared_in_one_run(
    due_records: AsyncEngine, worker_database: WorkerDatabase
) -> None:
    started = time.perf_counter()
    with worker_database.session() as db:
        outcome = AuditPersonalDataPurge(db).run()
    elapsed = time.perf_counter() - started

    assert outcome == AuditRetentionOutcome(cleared=RECORDS, batches=20, complete=True)
    assert elapsed < 240
    async with due_records.connect() as conn:
        left = (
            select(func.count()).select_from(AuditEvent).where(AuditEvent.pii_values.is_not(None))
        )
        assert (await conn.execute(left)).scalar_one() == 0
