"""Unit tests for avatar reclaim control flow at repository boundaries."""

import uuid
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import Any, cast

from sqlalchemy.orm import Session

from app.core.upload_storage import UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.repository import (
    AvatarReclaimCursor,
    AvatarReclaimRepository,
    LockedAccount,
)
from app.modules.account.service.account_gate import SyncAccountWriteGate
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference, avatar_scope
from app.modules.account.service.avatar_reclaim import (
    AvatarReclaimOutcome,
    AvatarReclaimService,
)
from tests.support.avatars import png

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


def _cursor(candidate: AccountAvatarReclaimCandidate) -> AvatarReclaimCursor:
    return AvatarReclaimCursor(
        eligible_at=candidate.eligible_at,
        user_id=candidate.user_id,
        object_key=candidate.object_key,
    )


class _ReclaimRepositoryStandIn:
    def __init__(
        self,
        candidates: list[AccountAvatarReclaimCandidate],
        *,
        locked_avatar: User | None,
    ) -> None:
        self._candidates = candidates
        self._locked_avatar = locked_avatar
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

    def on(self, session: Session) -> "_ReclaimRepositoryStandIn":
        """Act as the gate's row lock on ``session``."""
        self.session = session
        return self

    def acquire(self, user_id: uuid.UUID) -> User | None:
        if self._locked_avatar is None:
            return None
        # A real lock's UPDATE begins the transaction the gate mints against.
        if self.session.get_transaction() is None:
            self.session.begin()
        return User(id=user_id, avatar_url=self._locked_avatar.avatar_url)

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


def test_missing_candidate_owner_keeps_the_object_without_guessing_a_scope(tmp_path: Path) -> None:
    owner = uuid.uuid4()
    storage = UploadStorage(tmp_path / "uploads")
    reference = _save(storage, owner)
    candidate = _candidate(owner, reference.object_key)
    repository = _ReclaimRepositoryStandIn([candidate], locked_avatar=None)

    with Session() as db:
        outcome = AvatarReclaimService(
            db,
            storage=storage,
            clock=lambda: NOW,
            repository=cast(AvatarReclaimRepository, repository),
            gate=SyncAccountWriteGate(db, lock=cast(Any, repository.on(db))),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)
    assert repository.cursors == [None, _cursor(candidate)]
    with storage.open(avatar_scope(owner), reference.object_key) as stream:
        assert stream.read() == png()


def test_more_than_one_thousand_failures_advance_one_constant_size_cursor(tmp_path: Path) -> None:
    candidates = [
        _candidate(
            uuid.UUID(int=index + 1),
            f"{index + 1:032x}-{index + 2:032x}",
        )
        for index in range(1001)
    ]
    repository = _ReclaimRepositoryStandIn(candidates, locked_avatar=User(avatar_url=None))

    with Session() as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "missing"),
            clock=lambda: NOW,
            repository=cast(AvatarReclaimRepository, repository),
            gate=SyncAccountWriteGate(db, lock=cast(Any, repository.on(db))),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(1001, 0, 0, 0, 1001, 3, False)
    assert repository.cursors == [
        None,
        _cursor(candidates[499]),
        _cursor(candidates[999]),
        _cursor(candidates[1000]),
    ]


def _due(count: int) -> _ReclaimRepositoryStandIn:
    candidates = [
        _candidate(uuid.UUID(int=index + 1), f"{index + 1:032x}-{index + 2:032x}")
        for index in range(count)
    ]
    return _ReclaimRepositoryStandIn(candidates, locked_avatar=None)


def test_a_shared_deadline_earlier_than_the_time_budget_stops_the_run(tmp_path: Path) -> None:
    repository = _due(3)
    ticks = iter([0.0, 0.0, 10.0])

    with Session() as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "uploads"),
            clock=lambda: NOW,
            timer=lambda: next(ticks),
            repository=cast(AvatarReclaimRepository, repository),
            gate=SyncAccountWriteGate(db, lock=cast(Any, repository.on(db))),
        ).reclaim(deadline=10.0)

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)


def test_without_a_deadline_the_time_budget_still_applies(tmp_path: Path) -> None:
    repository = _due(3)
    ticks = iter([0.0, 0.0, 0.0, 10.0, 240.0])

    with Session() as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path / "uploads"),
            clock=lambda: NOW,
            timer=lambda: next(ticks),
            repository=cast(AvatarReclaimRepository, repository),
            gate=SyncAccountWriteGate(db, lock=cast(Any, repository.on(db))),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(2, 0, 0, 0, 2, 1, False)
