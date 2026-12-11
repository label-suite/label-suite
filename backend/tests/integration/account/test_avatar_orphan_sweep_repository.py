"""The orphan sweep repository writes its cursor only by compare-and-set."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import worker_session
from app.core.upload_listing import UploadListCursor
from app.modules.account.repository import AvatarOrphanSweepRepository
from app.modules.account.service.account_gate import AccountRequirement, SyncAccountWriteGate
from tests.factories.accounts import add_user
from tests.support.avatar_sweeps import ScanState, SweepHarness

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)
FIRST = UploadListCursor("a" * 32, f"{'1' * 32}-{'2' * 32}")
SECOND = UploadListCursor("b" * 32, f"{'3' * 32}-{'4' * 32}")


def _write(sweeps: SweepHarness, action: str, *args: object) -> bool:
    with worker_session(sweeps.worker) as db:
        repository = AvatarOrphanSweepRepository(db)
        written = bool(getattr(repository, action)(*args))
        db.commit()
        return written


def _insert(
    sweeps: SweepHarness, user_id: uuid.UUID, key: str, confirmed: datetime, eligible: datetime
) -> None:
    """Lock the account through the sweep's gate, then insert the candidate and commit."""
    with worker_session(sweeps.worker) as db:
        account = SyncAccountWriteGate(db).enter(user_id, AccountRequirement(state="exists"))
        AvatarOrphanSweepRepository(db).insert_candidate_if_absent(
            account, key, confirmed, eligible
        )
        db.commit()


def test_the_first_cycle_creates_the_row_and_a_running_cycle_cannot_restart(
    sweeps: SweepHarness,
) -> None:
    assert sweeps.state() is None

    assert _write(sweeps, "start_cycle", None, NOW) is True
    assert sweeps.state() == ScanState(None, NOW, None)
    with worker_session(sweeps.worker) as db:
        loaded = AvatarOrphanSweepRepository(db).load_cursor()
        assert loaded is not None and loaded.cycle_started_at == NOW

    assert _write(sweeps, "start_cycle", None, NOW + timedelta(hours=1)) is False
    assert sweeps.state() == ScanState(None, NOW, None)


def test_a_completed_cycle_restarts_with_an_empty_position(sweeps: SweepHarness) -> None:
    _write(sweeps, "start_cycle", None, NOW)
    assert _write(sweeps, "advance_cursor", None, FIRST, NOW) is True
    assert _write(sweeps, "complete_cycle", FIRST, NOW + timedelta(minutes=1)) is True
    assert sweeps.state() == ScanState(None, NOW, NOW + timedelta(minutes=1))

    later = NOW + timedelta(days=1)
    assert _write(sweeps, "start_cycle", None, later) is False
    assert _write(sweeps, "start_cycle", later, later) is False
    assert _write(sweeps, "start_cycle", NOW + timedelta(minutes=1), later) is True
    assert sweeps.state() == ScanState(None, later, None)


def test_a_stale_restart_after_another_run_restarted_and_completed_changes_nothing(
    sweeps: SweepHarness,
) -> None:
    _write(sweeps, "start_cycle", None, NOW)
    _write(sweeps, "complete_cycle", None, NOW)
    with worker_session(sweeps.worker) as stale_db:
        stale = AvatarOrphanSweepRepository(stale_db)
        loaded = stale.load_cursor()
        assert loaded is not None
        read_completed = loaded.last_completed_at
        stale_db.rollback()

        later, finished = NOW + timedelta(hours=1), NOW + timedelta(hours=2)
        assert _write(sweeps, "start_cycle", read_completed, later) is True
        assert _write(sweeps, "complete_cycle", None, finished) is True

        assert stale.start_cycle(read_completed, NOW + timedelta(hours=3)) is False
        stale_db.commit()
    assert sweeps.state() == ScanState(None, later, finished)


def test_a_stale_previous_position_changes_nothing(sweeps: SweepHarness) -> None:
    _write(sweeps, "start_cycle", None, NOW)
    _write(sweeps, "advance_cursor", None, FIRST, NOW)

    assert _write(sweeps, "advance_cursor", None, SECOND, NOW) is False
    assert _write(sweeps, "advance_cursor", SECOND, SECOND, NOW) is False
    assert _write(sweeps, "complete_cycle", None, NOW) is False
    assert _write(sweeps, "complete_cycle", SECOND, NOW) is False
    assert sweeps.state() == ScanState(FIRST, NOW, None)


def test_writes_without_a_running_cycle_change_nothing(sweeps: SweepHarness) -> None:
    assert _write(sweeps, "advance_cursor", None, FIRST, NOW) is False
    assert sweeps.state() is None
    _write(sweeps, "start_cycle", None, NOW)
    _write(sweeps, "complete_cycle", None, NOW)

    assert _write(sweeps, "advance_cursor", None, FIRST, NOW) is False
    assert sweeps.state() == ScanState(None, NOW, NOW)


def test_boundary_positions_can_be_stored_and_compared(sweeps: SweepHarness) -> None:
    batch_end = UploadListCursor.batch_end("a" * 32, "1" * 32)
    owner_end = UploadListCursor.owner_end("legacy-owner")
    _write(sweeps, "start_cycle", None, NOW)

    assert _write(sweeps, "advance_cursor", None, batch_end, NOW) is True
    assert _write(sweeps, "advance_cursor", batch_end, owner_end, NOW) is True
    assert sweeps.state() == ScanState(owner_end, NOW, None)


async def test_inserting_an_existing_candidate_keeps_both_times(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    key = f"{uuid.uuid4().hex}-{uuid.uuid4().hex}"
    first = (NOW, NOW + timedelta(hours=24))
    later = (NOW + timedelta(hours=6), NOW + timedelta(hours=30))

    _insert(sweeps, user.id, key, *first)
    _insert(sweeps, user.id, key, *later)

    assert sweeps.candidates() == {(user.id, key): first}
