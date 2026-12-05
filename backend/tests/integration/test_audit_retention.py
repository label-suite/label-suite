"""Integration tests for the daily clearing of audit personal data (both tiers).

Covers spec ``audit-log`` "稽核紀錄本身一直保留", "個資自寫下起保留 13 個月", "每天清除一
次，最多晚一天", "清除只換掉個資", the log line of "清除登記為每日工作且不經 API" and the
clearing half of "既有紀錄升級後同樣受保留期管理". ``AuditPersonalDataPurge`` runs on the
worker's sync session with an injected clock and a small batch size; records are written
through ``AuditRecorder`` with a fixed clock and always read back through
``summary_view``. The failing batch comes from a temporary trigger on the test database
(design D4), dropped in ``finally``; nothing in ``app`` is patched.

Audit rows cannot be deleted, so every test starts and ends with ``reset_audit_schema``,
and the worker's engine is disposed before that reset.
"""

import logging
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import JSON, DateTime, String, Text, Uuid, cast, column, func, insert, select, table
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder, summary_view
from app.core.audit_retention import (
    AuditPersonalDataPurge,
    AuditRetentionOutcome,
    AuditRetentionPolicy,
)
from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.clock import Clock, MonotonicClock, months_before
from app.core.config import WorkerSettings
from app.modules.account.models import User
from app.scheduler import tasks as scheduler_tasks
from app.scheduler.observability import LOGGER_NAME
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings, run_alembic
from tests.integration.conftest import reset_audit_schema
from tests.support.retention import SteppingClock, SteppingTimer

pytestmark = pytest.mark.integration

NOW = datetime(2027, 3, 31, 10, 0, tzinfo=UTC)
DUE = datetime(2026, 2, 28, 10, 0, tzinfo=UTC)
NOT_YET_DUE = DUE + timedelta(seconds=1)
ORIGINALS = ("Amy", "Amy Chen", "amy@example.com", "amy.chen@example.com")
COLUMNS = [AuditEvent.__table__.c[name] for name in AuditEvent.__table__.c.keys()]
OTHER_COLUMNS = [c for c in COLUMNS if c.name not in {"pii_values", "payload_summary"}]
SEEDER_REVISION = "5621efad6f67"
OLD_EVENTS = table(
    "audit_events",
    column("id"),
    column("actor_user_id", Uuid),
    column("actor_role", String),
    column("action", String),
    column("target_type", String),
    column("target_id", String),
    column("payload_summary", JSON),
    column("occurred_at", DateTime(timezone=True)),
)


@pytest.fixture
async def audit_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test engine at head with an empty audit table; reset again on exit."""
    await reset_audit_schema(db_engine)
    try:
        yield db_engine
    finally:
        await reset_audit_schema(db_engine)


@pytest.fixture
def worker(tmp_path: Path, audit_engine: AsyncEngine) -> Iterator[LabelSuiteCelery]:
    """The platform's Celery app on the same database; its pool must end empty."""
    database = make_test_database_settings(tmp_path)
    app = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            redis_url="redis://127.0.0.1:1",
            resend_api_key=None,
            mail_from=None,
            resend_api_base_url=None,
            celery_task_always_eager=False,
            log_level="INFO",
        )
    )
    db = database_of(app)
    assert db is not None
    try:
        yield app
        if db.engine is not None:
            assert db.engine.pool.checkedout() == 0  # type: ignore[attr-defined]
    finally:
        db.dispose()


def _purge(
    app: LabelSuiteCelery,
    *,
    clock: Clock = lambda: NOW,
    timer: MonotonicClock = lambda: 0.0,
    batch_size: int = 500,
) -> AuditRetentionOutcome:
    policy = AuditRetentionPolicy(batch_size=batch_size)
    with worker_session(app) as db:
        return AuditPersonalDataPurge(db, policy=policy, clock=clock, timer=timer).run()


async def _actor(engine: AsyncEngine) -> uuid.UUID:
    user_id = uuid.uuid4()
    row = {
        "id": user_id,
        "email": f"actor-{user_id.hex[:12]}@example.test",
        "name": "Actor Example",
        "role": "super_admin",
        "is_active": True,
        "created_at": DUE,
        "updated_at": DUE,
    }
    async with engine.begin() as conn:
        await conn.execute(insert(User), [row])
    return user_id


async def _record(
    engine: AsyncEngine,
    at: datetime,
    action: str = "user.updated",
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    actor: uuid.UUID | None = None,
) -> int:
    """Write one record through ``AuditRecorder`` at ``at``; default: Amy's rename."""
    entry = AuditEntry(
        action=action,
        target_type="user",
        target_id=uuid.uuid4().hex,
        actor=AuditActor.system() if actor is None else AuditActor.user(actor, "super_admin"),
        before={"name": "Amy", "email": "amy@example.com"} if before is None else before,
        after={"name": "Amy Chen", "email": "amy.chen@example.com"} if after is None else after,
    )
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        event = AuditRecorder(clock=lambda: at).record(session, entry)
        assert event is not None
        await session.commit()
        return event.id


async def _event(engine: AsyncEngine, event_id: int) -> AuditEvent:
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        return (await session.scalars(select(AuditEvent).where(AuditEvent.id == event_id))).one()


async def _stored(engine: AsyncEngine, event_id: int) -> tuple[Any, ...]:
    """Every column but ``pii_values``, ``payload_summary`` as its stored text."""
    query = select(*OTHER_COLUMNS, cast(AuditEvent.payload_summary, Text)).where(
        AuditEvent.id == event_id
    )
    async with engine.connect() as conn:
        return tuple((await conn.execute(query)).one())


async def _whole(engine: AsyncEngine, event_id: int) -> tuple[Any, ...]:
    """Every column, ``pii_values`` included."""
    async with engine.connect() as conn:
        return tuple((await conn.execute(select(*COLUMNS).where(AuditEvent.id == event_id))).one())


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return int((await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one())


async def _removed(engine: AsyncEngine, event_id: int) -> set[tuple[str, str]]:
    """Return the ``(field, side)`` cells that read back as removed."""
    view = summary_view(await _event(engine, event_id))
    return {
        (name, side)
        for name, change in view.changes.items()
        for side, slot in (("before", change.before), ("after", change.after))
        if slot.removed
    } | {(name, "details") for name, slot in view.details.items() if slot.removed}


ALL_FOUR = {("name", "before"), ("name", "after"), ("email", "before"), ("email", "after")}


async def test_the_record_itself_is_always_kept(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    """[06-02-S68] A record older than 13 months is still there after the clearing."""
    actor = await _actor(audit_engine)
    event_id = await _record(audit_engine, DUE - timedelta(days=400), actor=actor)
    before, count = await _event(audit_engine, event_id), await _count(audit_engine)

    outcome = _purge(worker)

    after = await _event(audit_engine, event_id)
    keep = ("occurred_at", "action", "actor_user_id", "actor_role", "target_type", "target_id")
    assert [getattr(after, name) for name in keep] == [getattr(before, name) for name in keep]
    assert await _count(audit_engine) == count
    assert outcome == AuditRetentionOutcome(cleared=1, batches=1, complete=True)


async def test_personal_data_younger_than_13_months_is_kept(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    """[06-02-S69] A record written a second after the cutoff keeps its personal data."""
    event_id = await _record(audit_engine, NOT_YET_DUE)

    outcome = _purge(worker)

    view = summary_view(await _event(audit_engine, event_id))
    assert (view.changes["name"].before.value, view.changes["name"].after.value) == (
        "Amy",
        "Amy Chen",
    )
    assert view.changes["email"].before.value == "amy@example.com"
    assert view.changes["email"].after.value == "amy.chen@example.com"
    assert await _removed(audit_engine, event_id) == set()
    assert outcome == AuditRetentionOutcome(cleared=0, batches=0, complete=True)


async def test_personal_data_13_months_old_is_cleared(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    """[06-02-S70] A record written exactly at the cutoff has its personal data cleared."""
    actor = await _actor(audit_engine)
    event_id = await _record(audit_engine, DUE, actor=actor)
    stored = await _stored(audit_engine, event_id)

    _purge(worker)

    event = await _event(audit_engine, event_id)
    assert await _removed(audit_engine, event_id) == ALL_FOUR
    assert all(
        slot.value is None
        for c in summary_view(event).changes.values()
        for slot in (c.before, c.after)
    )
    assert event.pii_values is None
    assert await _stored(audit_engine, event_id) == stored


async def test_personal_data_is_cleared_at_most_a_day_late(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    """[06-02-S71] Due after today's run, the record is cleared by tomorrow's run."""
    event_id = await _record(audit_engine, datetime(2026, 1, 15, 12, 0, tzinfo=UTC))

    _purge(worker, clock=lambda: datetime(2027, 2, 15, 10, 0, tzinfo=UTC))
    assert await _removed(audit_engine, event_id) == set()

    _purge(worker, clock=lambda: datetime(2027, 2, 16, 10, 0, tzinfo=UTC))
    assert await _removed(audit_engine, event_id) == ALL_FOUR


async def test_clearing_replaces_only_the_personal_data(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    """[06-02-S72] After clearing, the four originals are gone and nothing else moved."""
    actor = await _actor(audit_engine)
    event_id = await _record(audit_engine, DUE, actor=actor)
    stored, count = await _stored(audit_engine, event_id), await _count(audit_engine)

    _purge(worker)

    whole = " ".join(str(value) for value in await _whole(audit_engine, event_id))
    assert [value for value in ORIGINALS if value in whole] == []
    assert await _removed(audit_engine, event_id) == ALL_FOUR
    assert await _stored(audit_engine, event_id) == stored
    assert await _count(audit_engine) == count


async def test_a_record_without_personal_data_is_left_alone(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    event_id = await _record(
        audit_engine,
        DUE - timedelta(days=30),
        action="user.deactivated",
        before={"is_active": True},
        after={"is_active": False},
    )
    whole = await _whole(audit_engine, event_id)

    outcome = _purge(worker)

    assert await _whole(audit_engine, event_id) == whole
    assert await _removed(audit_engine, event_id) == set()
    assert outcome.cleared == 0


async def test_an_unfinished_run_is_carried_on_oldest_first(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    ids = [await _record(audit_engine, DUE - timedelta(hours=5 - n)) for n in range(5)]

    first = _purge(worker, timer=SteppingTimer(120.0), batch_size=2)

    assert first == AuditRetentionOutcome(cleared=4, batches=2, complete=False)
    assert [bool(await _removed(audit_engine, i)) for i in ids] == [True] * 4 + [False]

    second = _purge(worker, clock=lambda: NOW + timedelta(days=1), batch_size=2)

    assert second == AuditRetentionOutcome(cleared=1, batches=1, complete=True)
    assert all([await _removed(audit_engine, i) == ALL_FOUR for i in ids])


async def test_the_time_budget_ignores_wall_clock_jumps(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    ids = [await _record(audit_engine, DUE - timedelta(hours=5 - n)) for n in range(5)]
    wall = SteppingClock(NOW, timedelta(hours=1))

    outcome = _purge(worker, clock=wall, timer=lambda: 0.0, batch_size=2)

    assert outcome == AuditRetentionOutcome(cleared=5, batches=3, complete=True)
    assert wall.calls == 1
    assert all([await _removed(audit_engine, i) == ALL_FOUR for i in ids])


async def test_running_again_the_same_day_changes_nothing(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    ids = [await _record(audit_engine, DUE), await _record(audit_engine, NOT_YET_DUE)]
    _purge(worker)
    rows = [await _whole(audit_engine, i) for i in ids]

    again = _purge(worker)

    assert again == AuditRetentionOutcome(cleared=0, batches=0, complete=True)
    assert [await _whole(audit_engine, i) for i in ids] == rows


FAILING_TRIGGER = "audit_events_test_fail_batch"
FAILURE = "test batch failure"


async def _fail_updates_of(engine: AsyncEngine, event_id: int) -> None:
    """Add a temporary trigger that refuses any update of row ``event_id``."""
    async with engine.begin() as conn:
        if TEST_DATABASE_URL is None:
            await conn.exec_driver_sql(
                f"CREATE TRIGGER {FAILING_TRIGGER} BEFORE UPDATE ON audit_events"
                f" WHEN OLD.id = {event_id} BEGIN SELECT RAISE(ABORT, '{FAILURE}'); END"
            )
            return
        await conn.exec_driver_sql(
            f"CREATE FUNCTION {FAILING_TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $$"
            f" BEGIN RAISE EXCEPTION '{FAILURE}' USING ERRCODE = 'restrict_violation'; END $$"
        )
        await conn.exec_driver_sql(
            f"CREATE TRIGGER {FAILING_TRIGGER} BEFORE UPDATE ON audit_events FOR EACH ROW"
            f" WHEN (OLD.id = {event_id}) EXECUTE FUNCTION {FAILING_TRIGGER}()"
        )


async def _drop_failing_trigger(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        if TEST_DATABASE_URL is None:
            await conn.exec_driver_sql(f"DROP TRIGGER IF EXISTS {FAILING_TRIGGER}")
            return
        await conn.exec_driver_sql(f"DROP TRIGGER IF EXISTS {FAILING_TRIGGER} ON audit_events")
        await conn.exec_driver_sql(f"DROP FUNCTION IF EXISTS {FAILING_TRIGGER}()")


async def test_a_failed_batch_keeps_the_batches_before_it(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    ids = [await _record(audit_engine, DUE - timedelta(hours=4 - n)) for n in range(4)]
    second_batch = [await _whole(audit_engine, i) for i in ids[2:]]
    await _fail_updates_of(audit_engine, ids[2])
    try:
        with pytest.raises(IntegrityError) as caught:
            _purge(worker, batch_size=2)
    finally:
        await _drop_failing_trigger(audit_engine)

    assert type(caught.value) is IntegrityError
    assert FAILURE in str(caught.value.orig)
    assert [await _removed(audit_engine, i) for i in ids[:2]] == [ALL_FOUR, ALL_FOUR]
    assert [await _whole(audit_engine, i) for i in ids[2:]] == second_batch


async def _write_before_upgrade(engine: AsyncEngine, action: str, changes: dict[str, Any]) -> int:
    async with engine.begin() as conn:
        result = await conn.execute(
            insert(OLD_EVENTS).returning(OLD_EVENTS.c.id),
            [
                {
                    "actor_user_id": None,
                    "actor_role": "system",
                    "action": action,
                    "target_type": "user",
                    "target_id": uuid.uuid4().hex,
                    "payload_summary": {"changes": changes, "details": {}},
                    "occurred_at": DUE - timedelta(days=1),
                }
            ],
        )
        return int(result.scalar_one())


async def test_records_written_before_the_upgrade_can_be_cleared(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery
) -> None:
    await run_alembic(audit_engine, "downgrade", SEEDER_REVISION)
    created = await _write_before_upgrade(
        audit_engine,
        "user.created",
        {
            "email": {"from": None, "to": "amy@example.com"},
            "name": {"from": None, "to": "Amy"},
            "role": {"from": None, "to": "user"},
        },
    )
    updated = await _write_before_upgrade(
        audit_engine,
        "user.updated",
        {
            "email": {"from": "amy@example.com", "to": "amy.chen@example.com"},
            "name": {"from": "Amy", "to": "Amy Chen"},
        },
    )
    await run_alembic(audit_engine, "upgrade", "head")
    assert await _removed(audit_engine, created) == set()

    outcome = _purge(worker)

    assert outcome == AuditRetentionOutcome(cleared=2, batches=1, complete=True)
    assert await _removed(audit_engine, created) == {("name", "after"), ("email", "after")}
    assert await _removed(audit_engine, updated) == ALL_FOUR
    view = summary_view(await _event(audit_engine, created))
    assert (view.changes["role"].after.value, view.changes["name"].before.removed) == (
        "user",
        False,
    )


async def test_the_run_log_holds_no_personal_data(
    audit_engine: AsyncEngine, worker: LabelSuiteCelery, caplog: pytest.LogCaptureFixture
) -> None:
    actor = await _actor(audit_engine)
    due = months_before(datetime.now(UTC), 14)
    ids = [
        await _record(audit_engine, due, before={"email": "amy@example.com"}, after={}, actor=actor)
        for _ in range(2)
    ]
    caplog.set_level(logging.INFO, logger=LOGGER_NAME)

    worker.tasks[scheduler_tasks.PURGE_AUDIT_PERSONAL_DATA_TASK_NAME].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == LOGGER_NAME]
    assert lines == ["auditRetention=personal_data cleared=2 batches=1 complete=true"]
    assert "amy@example.com" not in caplog.text and str(actor) not in caplog.text
    assert [await _removed(audit_engine, i) for i in ids] == [{("email", "before")}] * 2
