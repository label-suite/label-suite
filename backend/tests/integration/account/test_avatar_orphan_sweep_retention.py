"""The orphan sweep only records first confirmations; deletion waits 24 hours.

Spec ``account-retention``: "掃描首次確認無引用後才開始二十四小時保留" and "對不到帳號
的私有物件永久保留". Every test runs on SQLite and on PostgreSQL with an injected clock.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.service.avatar import avatar_scope
from tests.factories.accounts import add_user
from tests.support.avatar_sweeps import SweepHarness
from tests.support.avatars import png

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)
DAY = timedelta(hours=24)
ALMOST = timedelta(hours=23, minutes=59)
LEGACY = "0-legacy-owner"


def _sweep(sweeps: SweepHarness, at: datetime) -> None:
    sweeps.sweep(at + timedelta(seconds=240), clock=lambda: at)


async def test_the_current_avatar_is_never_made_a_candidate(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    current = sweeps.save(user.id, png(1))
    orphan = sweeps.save(user.id, png(2))
    user.avatar_url = sweeps.reference(current)
    await account_db.commit()

    outcome = sweeps.sweep(NOW + timedelta(seconds=240), clock=lambda: NOW)

    assert (outcome.referenced, outcome.confirmed) == (1, 1)
    assert list(sweeps.candidates()) == [(user.id, orphan)]
    with sweeps.storage.open(avatar_scope(user.id), current) as stream:
        assert stream.read() == png(1)


async def test_a_first_confirmation_creates_a_candidate_without_deleting(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    orphan = sweeps.save(user.id)

    _sweep(sweeps, NOW)

    assert sweeps.candidates() == {(user.id, orphan): (NOW, NOW + DAY)}
    assert sweeps.exists(user.id, orphan)


async def test_reruns_and_later_cycles_keep_the_first_confirmation(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    orphan = sweeps.save(user.id)

    for at in (NOW, NOW + timedelta(minutes=5), NOW + timedelta(hours=6)):
        _sweep(sweeps, at)

    assert sweeps.candidates() == {(user.id, orphan): (NOW, NOW + DAY)}
    state = sweeps.state()
    assert state is not None and state.cycle_started_at == NOW + timedelta(hours=6)


async def test_an_existing_candidate_keeps_its_later_deadline(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    detached = sweeps.save(user.id)
    times = (NOW - timedelta(hours=1), NOW + timedelta(hours=30))
    account_db.add(
        AccountAvatarReclaimCandidate(
            user_id=user.id, object_key=detached, detached_at=times[0], eligible_at=times[1]
        )
    )
    await account_db.commit()

    _sweep(sweeps, NOW)

    assert sweeps.candidates() == {(user.id, detached): times}


@pytest.mark.parametrize("anonymized", [False, True], ids=["active", "anonymized"])
async def test_deletion_waits_twenty_four_hours_after_the_first_confirmation(
    sweeps: SweepHarness, account_db: AsyncSession, anonymized: bool
) -> None:
    user = await add_user(account_db, anonymized=anonymized)
    orphan = sweeps.save(user.id)

    _, swept = sweeps.daily(NOW)
    assert (swept.confirmed, list(sweeps.candidates())) == (1, [(user.id, orphan)])

    kept, _ = sweeps.daily(NOW + ALMOST)
    assert (kept.deleted, sweeps.exists(user.id, orphan)) == (0, True)
    assert list(sweeps.candidates()) == [(user.id, orphan)]

    deleted, _ = sweeps.daily(NOW + DAY)
    assert (deleted.deleted, sweeps.exists(user.id, orphan)) == (1, False)
    assert sweeps.candidates() == {}


async def test_an_owner_that_is_not_an_account_id_is_kept_in_every_cycle(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    legacy = sweeps.save(LEGACY)
    orphan = sweeps.save(user.id)

    _, first = sweeps.daily(NOW)
    second_reclaim, second = sweeps.daily(NOW + DAY + timedelta(hours=1))
    third_reclaim, third = sweeps.daily(NOW + 2 * DAY + timedelta(hours=2))

    assert [cycle.unknown_owner for cycle in (first, second, third)] == [1, 1, 1]
    assert all(cycle.complete for cycle in (first, second, third))
    assert (first.confirmed, second_reclaim.deleted, third_reclaim.processed) == (1, 1, 0)
    assert not sweeps.exists(user.id, orphan)
    assert sweeps.exists(LEGACY, legacy)
    assert sweeps.candidates() == {}


async def test_an_account_id_without_an_account_row_is_kept(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    owner = uuid.uuid4()
    stray = sweeps.save(owner)

    _, swept = sweeps.daily(NOW)
    _, again = sweeps.daily(NOW + DAY + timedelta(hours=1))

    assert (swept.unknown_owner, swept.complete) == (1, True)
    assert (again.unknown_owner, again.complete) == (1, True)
    assert sweeps.exists(owner, stray)
    assert sweeps.candidates() == {}
    state = sweeps.state()
    assert state is not None and state.position is None
