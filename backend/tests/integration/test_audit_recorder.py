"""Integration tests for ``AuditRecorder.record`` on a real database (both tiers).

Covers the database Scenarios of spec ``audit-log``: one record in the caller's
transaction, invisible until commit, two actions in one transaction, the server's UTC
time, the actor's system-role snapshot, the task role only in ``details``, no record for
an unchanged value, only changed fields, a failed audit write rolling the business change
back, personal data kept apart in ``pii_values`` and read back through ``summary_view``
(a value, a cell that had none, a record with none), a newly registered action,
64-character names, no answer fields (Hard Rule 6), and a system change through the
worker's sync ``Session``.
The business change is a ``users`` column, standing in for any module's data.

Audit rows cannot be deleted, so the module shares one engine, resets the database on entry
and exit (design D8) and asserts on row-count differences or its own targets. The worker
database is disposed before the exit reset, so no open connection holds up its
``ALTER TABLE`` on PostgreSQL. Registries and the clock come in through the constructor;
nothing in ``app`` is patched.
"""

import json
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.audit import (
    AuditActor,
    AuditChangeView,
    AuditEntry,
    AuditEntryError,
    AuditEvent,
    AuditRecorder,
    AuditSlot,
    summary_view,
)
from app.core.audit_registry import AuditActionSpec, AuditFieldSpec, AuditRegistry
from app.core.db import create_engine
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from tests.conftest import make_test_database_settings
from tests.integration.conftest import reset_audit_schema

pytestmark = [pytest.mark.integration, pytest.mark.asyncio(loop_scope="module")]

FIXED_NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
LONG_ACTION = "a" * 64
LONG_TARGET = "t" * 64
TASK_ID = uuid.uuid4()


def _change(action: str, target_type: str, *fields: AuditFieldSpec) -> AuditActionSpec:
    return AuditActionSpec(action, target_type, "change", "optional", fields)


REGISTRY = AuditRegistry(
    (
        _change(
            "sample.published",
            "sample",
            AuditFieldSpec("status", pii=False),
            AuditFieldSpec("name", pii=False),
            AuditFieldSpec("task_role", pii=False),
        ),
        _change("sample.archived", "sample", AuditFieldSpec("archived", pii=False)),
        _change(
            "user.email_changed",
            "user",
            AuditFieldSpec("email", pii=True),
            AuditFieldSpec("status", pii=False),
        ),
        _change("sample.renamed", "sample", AuditFieldSpec("name", pii=False)),
        _change("user.named", "user", AuditFieldSpec("name", pii=True)),
        _change(LONG_ACTION, LONG_TARGET, AuditFieldSpec("status", pii=False)),
    )
)
RECORDER = AuditRecorder(registry=REGISTRY, clock=lambda: FIXED_NOW)


@pytest.fixture(scope="module")
def audit_dir(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The directory holding this module's SQLite file (unused on PostgreSQL)."""
    return tmp_path_factory.mktemp("audit-recorder")


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def audit_engine(audit_dir: Path) -> AsyncIterator[AsyncEngine]:
    """Yield one engine at head with an empty audit table; reset and dispose it on exit."""
    engine = create_engine(make_test_database_settings(audit_dir))
    try:
        await reset_audit_schema(engine)
        try:
            yield engine
        finally:
            await reset_audit_schema(engine)
    finally:
        await engine.dispose()


@pytest.fixture(scope="module")
def worker_database(audit_dir: Path, audit_engine: AsyncEngine) -> Iterator[WorkerDatabase]:
    """Yield a worker database on the same database; disposed before the exit reset."""
    database = WorkerDatabase(make_test_database_settings(audit_dir))
    try:
        yield database
    finally:
        database.dispose()


def _sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def _new_user(engine: AsyncEngine, role: str = "user") -> uuid.UUID:
    user_id = uuid.uuid4()
    row = {
        "id": user_id,
        "email": f"rec-{user_id.hex[:12]}@example.test",
        "name": "draft",
        "role": role,
        "is_active": True,
        "created_at": FIXED_NOW,
        "updated_at": FIXED_NOW,
    }
    async with engine.begin() as conn:
        await conn.execute(insert(User), [row])
    return user_id


async def _user_name(engine: AsyncEngine, user_id: uuid.UUID) -> str:
    async with engine.connect() as conn:
        return str((await conn.execute(select(User.name).where(User.id == user_id))).scalar_one())


async def _rows(engine: AsyncEngine, target_id: str) -> list[AuditEvent]:
    """Read the records of ``target_id`` on a fresh session, oldest first."""
    query = select(AuditEvent).where(AuditEvent.target_id == target_id).order_by(AuditEvent.id)
    async with _sessions(engine)() as session:
        return list((await session.scalars(query)).all())


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return int((await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one())


def _entry(user_id: uuid.UUID, **overrides: Any) -> AuditEntry:
    values: dict[str, Any] = {
        "action": "sample.published",
        "target_type": "sample",
        "target_id": str(user_id),
        "actor": AuditActor.user(user_id, "user"),
        "before": {"status": "draft"},
        "after": {"status": "published"},
    } | overrides
    return AuditEntry(**values)


async def _rename_and_record(
    engine: AsyncEngine, user_id: uuid.UUID, *entries: AuditEntry
) -> list[AuditEvent | None]:
    async with _sessions(engine)() as session:
        await session.execute(update(User).where(User.id == user_id).values(name="published"))
        recorded = [RECORDER.record(session, entry) for entry in entries]
        await session.commit()
    return recorded


async def test_a_real_change_writes_exactly_one_record_with_the_business_change(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)

    await _rename_and_record(audit_engine, user_id, _entry(user_id))

    rows = await _rows(audit_engine, str(user_id))
    assert await _user_name(audit_engine, user_id) == "published"
    assert await _count(audit_engine) == count + 1
    assert len(rows) == 1
    assert rows[0].payload_summary == {
        "changes": {"status": {"from": "draft", "to": "published"}},
        "details": {},
    }
    assert rows[0].request_id is None


async def test_another_connection_cannot_read_the_record_before_commit(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)

    async with _sessions(audit_engine)() as session:
        RECORDER.record(session, _entry(user_id))
        await session.flush()
        before_commit = await _rows(audit_engine, str(user_id))
        await session.commit()

    assert before_commit == []
    assert len(await _rows(audit_engine, str(user_id))) == 1


async def test_two_actions_in_one_transaction_write_one_record_each(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)
    second = _entry(user_id, action="sample.archived", before={}, after={"archived": True})

    await _rename_and_record(audit_engine, user_id, _entry(user_id), second)

    rows = await _rows(audit_engine, str(user_id))
    assert await _count(audit_engine) == count + 2
    assert [row.action for row in rows] == ["sample.published", "sample.archived"]


async def test_the_time_is_the_server_clock_in_utc(audit_engine: AsyncEngine) -> None:
    user_id = await _new_user(audit_engine)

    await _rename_and_record(audit_engine, user_id, _entry(user_id))

    occurred_at = (await _rows(audit_engine, str(user_id)))[0].occurred_at
    assert occurred_at == FIXED_NOW
    assert occurred_at.isoformat() == "2026-12-04T03:00:00+00:00"


async def test_the_actor_role_is_the_system_role_at_the_time(audit_engine: AsyncEngine) -> None:
    user_id = await _new_user(audit_engine, role="super_admin")
    entry = _entry(user_id, actor=AuditActor.user(user_id, "super_admin"))

    await _rename_and_record(audit_engine, user_id, entry)
    async with audit_engine.begin() as conn:
        await conn.execute(update(User).where(User.id == user_id).values(role="user"))

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert (event.actor_user_id, event.actor_role) == (user_id, "super_admin")


async def test_a_task_role_appears_only_in_a_registered_details_field(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(user_id, task_id=TASK_ID, details={"task_role": "reviewer"})

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert event.actor_role == "user"
    assert event.task_id == TASK_ID
    assert event.payload_summary["details"] == {"task_role": "reviewer"}
    assert "reviewer" not in str(event.payload_summary["changes"])


async def test_an_unchanged_value_writes_no_record(audit_engine: AsyncEngine) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)
    same = _entry(user_id, after={"status": "draft"})

    recorded = await _rename_and_record(audit_engine, user_id, same)

    assert recorded == [None]
    assert await _user_name(audit_engine, user_id) == "published"
    assert await _count(audit_engine) == count


async def test_only_the_changed_fields_enter_the_summary(audit_engine: AsyncEngine) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(
        user_id,
        before={"name": "A", "status": "draft"},
        after={"name": "A", "status": "published"},
    )

    await _rename_and_record(audit_engine, user_id, entry)

    changes = (await _rows(audit_engine, str(user_id)))[0].payload_summary["changes"]
    assert list(changes) == ["status"]


async def test_a_failed_audit_write_rolls_back_the_business_change(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)
    ghost = _entry(user_id, actor=AuditActor.user(uuid.uuid4(), "user"))

    with pytest.raises(IntegrityError):
        await _rename_and_record(audit_engine, user_id, ghost)

    assert await _user_name(audit_engine, user_id) == "draft"
    assert await _count(audit_engine) == count


async def test_personal_data_is_stored_as_given_and_listed_by_action(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(
        user_id,
        action="user.email_changed",
        target_type="user",
        before={"email": "a@example.com", "status": "active"},
        after={"email": "b@example.com", "status": "inactive"},
    )

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert summary_view(event).changes == {
        "email": AuditChangeView(
            AuditSlot("a@example.com", False), AuditSlot("b@example.com", False)
        ),
        "status": AuditChangeView(AuditSlot("active", False), AuditSlot("inactive", False)),
    }
    assert event.payload_summary["changes"]["status"] == {"from": "active", "to": "inactive"}
    assert "@example.com" not in json.dumps(event.payload_summary)
    assert event.pii_values == {
        "changes": {"email": {"from": "a@example.com", "to": "b@example.com"}},
        "details": {},
    }
    assert REGISTRY.pii_fields("user.email_changed") == ("email",)


async def test_a_personal_cell_that_had_no_value_is_not_marked(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(
        user_id, action="user.named", target_type="user", before={}, after={"name": "Amy"}
    )

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert summary_view(event).changes == {
        "name": AuditChangeView(AuditSlot(None, False), AuditSlot("Amy", False))
    }
    assert event.payload_summary["pii"] == {"changes": {"name": ["to"]}, "details": []}
    assert event.pii_values == {"changes": {"name": {"to": "Amy"}}, "details": {}}


async def test_a_record_without_personal_values_keeps_no_personal_data(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(
        user_id,
        action="user.email_changed",
        target_type="user",
        before={"status": "active"},
        after={"status": "inactive"},
    )

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert event.pii_values is None
    assert "pii" not in event.payload_summary
    async with audit_engine.connect() as conn:
        stored = await conn.execute(
            select(AuditEvent.id).where(AuditEvent.id == event.id, AuditEvent.pii_values.is_(None))
        )
        assert stored.scalar_one() == event.id


async def test_a_newly_registered_action_writes_with_the_same_recorder(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(user_id, action="sample.renamed", before={"name": "A"}, after={"name": "B"})

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert (event.action, event.target_type) == ("sample.renamed", "sample")


async def test_64_char_action_and_target_type_read_back_unchanged(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(user_id, action=LONG_ACTION, target_type=LONG_TARGET)

    await _rename_and_record(audit_engine, user_id, entry)

    event = (await _rows(audit_engine, str(user_id)))[0]
    assert (event.action, event.target_type) == (LONG_ACTION, LONG_TARGET)


def _keys(value: object) -> set[str]:
    """Return every dict key at any depth of ``value``, lower-cased."""
    if isinstance(value, dict):
        return {str(k).lower() for k in value} | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for item in value for k in _keys(item)}
    return set()


@pytest.mark.parametrize(
    ("overrides", "reason", "field", "key"),
    [
        ({"before": {}, "after": {"answer": "label-A"}}, "unknown_field", "answer", "answer"),
        (
            {"before": {}, "after": {"ground_truth": "label-A"}},
            "unknown_field",
            "ground_truth",
            "ground_truth",
        ),
        (
            {"details": {"task_role": {"meta": {"Answer": "label-A"}}}},
            "invalid_value",
            "task_role",
            "answer",
        ),
        (
            {"before": {}, "after": {"name": [{"GROUND_TRUTH": "label-A"}]}},
            "invalid_value",
            "name",
            "ground_truth",
        ),
    ],
    ids=["answer-field", "ground-truth-field", "nested-answer-key", "nested-ground-truth-key"],
)
async def test_an_answer_field_is_rejected_and_no_record_is_written(
    audit_engine: AsyncEngine, overrides: dict[str, Any], reason: str, field: str, key: str
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)
    entry = _entry(user_id, **overrides)

    async with _sessions(audit_engine)() as session:
        await session.execute(update(User).where(User.id == user_id).values(name="published"))
        with pytest.raises(AuditEntryError) as caught:
            RECORDER.record(session, entry)
        await session.rollback()

    assert (caught.value.reason, caught.value.field) == (reason, field)
    assert await _count(audit_engine) == count
    assert await _user_name(audit_engine, user_id) == "draft"
    async with audit_engine.connect() as conn:
        summaries = (await conn.execute(select(AuditEvent.payload_summary))).scalars().all()
    assert not [s for s in summaries if key in _keys(s)]


async def test_a_system_change_through_the_worker_session_is_recorded_as_the_system(
    audit_engine: AsyncEngine, worker_database: WorkerDatabase
) -> None:
    user_id = await _new_user(audit_engine)
    entry = _entry(user_id, actor=AuditActor.system())

    with worker_database.session() as session:
        session.execute(update(User).where(User.id == user_id).values(name="published"))
        event = RECORDER.record(session, entry)
        session.commit()

    rows = await _rows(audit_engine, str(user_id))
    assert event is not None
    assert len(rows) == 1
    stored = rows[0]
    assert (stored.actor_user_id, stored.actor_role, stored.request_id) == (None, "system", None)
    assert await _user_name(audit_engine, user_id) == "published"


async def test_a_failed_audit_write_in_the_worker_session_rolls_back_the_change(
    audit_engine: AsyncEngine, worker_database: WorkerDatabase
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)
    ghost = _entry(user_id, actor=AuditActor.user(uuid.uuid4(), "user"))

    with pytest.raises(IntegrityError), worker_database.session() as session:
        session.execute(update(User).where(User.id == user_id).values(name="published"))
        RECORDER.record(session, ghost)
        session.commit()

    assert await _user_name(audit_engine, user_id) == "draft"
    assert await _count(audit_engine) == count
    assert await _rows(audit_engine, str(user_id)) == []
