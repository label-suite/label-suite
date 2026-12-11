"""Avatar reclaim control flow at repository boundaries, on a real worker session.

The candidate repository is a stand-in, but the account write gate and its row lock are
real (issue #1017): a candidate's owner is a row in the test database, or missing.
"""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import cast

import pytest
from sqlalchemy import Engine, insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.core.upload_storage import UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.repository import (
    AvatarReclaimCursor,
    AvatarReclaimRepository,
    LockedAccount,
)
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference, avatar_scope
from app.modules.account.service.avatar_reclaim import (
    AvatarReclaimOutcome,
    AvatarReclaimService,
)
from tests.conftest import make_test_database_settings
from tests.support.avatars import png

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


@pytest.fixture
def engine(account_db: AsyncSession, tmp_path: Path) -> Iterator[Engine]:
    """A worker-side engine on the migrated test database, with no account rows."""
    sync = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        yield sync
    finally:
        sync.dispose()


def _store_owners(engine: Engine, owners: list[uuid.UUID]) -> None:
    """Insert each owner as an active account without an avatar."""
    with Session(engine) as db:
        db.execute(
            insert(User),
            [
                {
                    "id": owner,
                    "email": f"{owner.hex}@example.com",
                    "name": "n",
                    "role": "user",
                    "is_active": True,
                }
                for owner in owners
            ],
        )
        db.commit()


def _cursor(candidate: AccountAvatarReclaimCandidate) -> AvatarReclaimCursor:
    return AvatarReclaimCursor(
        eligible_at=candidate.eligible_at,
        user_id=candidate.user_id,
        object_key=candidate.object_key,
    )


class _ReclaimRepositoryDouble:
    def __init__(
        self,
        candidates: list[AccountAvatarReclaimCandidate],
    ) -> None:
        self._candidates = candidates
        self._positions = {_cursor(candidate): index for index, candidate in enumerate(candidates)}
        self.cursors: list[AvatarReclaimCursor | None] = []

    def due_batch(
        self,
        _now: datetime,
        limit: int,
        after: AvatarReclaimCursor | None,
    ) -> list[AccountAvatarReclaimCandidate]:
        self.cursors.append(after)
        start = 0 if after is None else self._positions[after] + 1
        return [
            candidate
            for candidate in self._candidates[start : start + limit]
            if candidate.eligible_at <= _now
        ]

    def delete(self, _account: LockedAccount, _object_key: str) -> int:
        raise AssertionError("a retained failure must not delete its candidate")


def _candidate(owner: uuid.UUID, object_key: str) -> AccountAvatarReclaimCandidate:
    return AccountAvatarReclaimCandidate(
        user_id=owner,
        object_key=object_key,
        detached_at=NOW,
        eligible_at=NOW,
    )


def _save(storage: UploadStorage, owner: uuid.UUID) -> AvatarReference:
    batch = storage.begin(avatar_scope(owner))
    saved = batch.stage(BytesIO(png()), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    return AvatarReference.from_upload(saved)


def test_missing_candidate_owner_keeps_the_object_without_guessing_a_scope(
    engine: Engine, tmp_path: Path
) -> None:
    owner = uuid.uuid4()
    storage = UploadStorage(tmp_path / "uploads")
    reference = _save(storage, owner)
    candidate = _candidate(owner, reference.object_key)
    repository = _ReclaimRepositoryDouble([candidate])

    with Session(engine) as db:
        outcome = AvatarReclaimService(
            db,
            storage=storage,
            clock=lambda: NOW,
            repository=cast(AvatarReclaimRepository, repository),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)
    assert repository.cursors == [None, _cursor(candidate)]
    with storage.open(avatar_scope(owner), reference.object_key) as stream:
        assert stream.read() == png()


def test_more_than_one_thousand_failures_advance_one_constant_size_cursor(
    engine: Engine, tmp_path: Path
) -> None:
    candidates = [
        _candidate(
            uuid.UUID(int=index + 1),
            f"{index + 1:032x}-{index + 2:032x}",
        )
        for index in range(1001)
    ]
    _store_owners(engine, [candidate.user_id for candidate in candidates])
    repository = _ReclaimRepositoryDouble(candidates)

    with Session(engine) as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "missing"),
            clock=lambda: NOW,
            repository=cast(AvatarReclaimRepository, repository),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(1001, 0, 0, 0, 1001, 3, False)
    assert repository.cursors == [
        None,
        _cursor(candidates[499]),
        _cursor(candidates[999]),
        _cursor(candidates[1000]),
    ]


def _due(count: int) -> _ReclaimRepositoryDouble:
    candidates = [
        _candidate(uuid.UUID(int=index + 1), f"{index + 1:032x}-{index + 2:032x}")
        for index in range(count)
    ]
    return _ReclaimRepositoryDouble(candidates)


def test_a_shared_deadline_earlier_than_the_time_budget_stops_the_run(
    engine: Engine, tmp_path: Path
) -> None:
    repository = _due(3)
    ticks = iter([0.0, 0.0, 10.0])

    with Session(engine) as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "uploads"),
            clock=lambda: NOW,
            timer=lambda: next(ticks),
            repository=cast(AvatarReclaimRepository, repository),
        ).reclaim(deadline=10.0)

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)


def test_without_a_deadline_the_time_budget_still_applies(engine: Engine, tmp_path: Path) -> None:
    repository = _due(3)
    ticks = iter([0.0, 0.0, 0.0, 10.0, 240.0])

    with Session(engine) as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "uploads"),
            clock=lambda: NOW,
            timer=lambda: next(ticks),
            repository=cast(AvatarReclaimRepository, repository),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(2, 0, 0, 0, 2, 1, False)
