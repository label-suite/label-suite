"""``PasswordLinkService`` step order over recording repositories (task 3.1, design D7).

The order of the steps is what this layer checks (system-design §用連結設定密碼：步驟與
交易): the new password is hashed before any write (clarification D17), the link is used
with the conditional update, the account is checked, the password and
``credential_version`` are written, the account's other links are invalidated, the
pending Email change is cancelled, every session is revoked and the transaction commits
once. ``check`` only reads. Any refusal or
failure rolls back and commits nothing. Whether the rollback really undoes the writes is
shown on both databases in ``tests/integration/account/test_password_link_service.py``.

The account write gate and its row lock are real (issue #1017): the account is a row in
the test database and the session is a real one whose ``commit`` and ``rollback`` are
noted in the event log; a rollback reads the account back, as a later request would. The
file is named ``_order`` because ``test_password_link_service.py`` already exists here.
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import LockedAccount
from app.modules.account.service import LinkUnusableError, PasswordLinkService

pytestmark = pytest.mark.integration

NOW = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
CANDIDATE = "NewSecret123"
HASHED = "$argon2id$v=19$stand-in"


def _user(**overrides: Any) -> User:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "email": "owner@example.com",
        "name": "王小明",
        "hashed_password": None,
        "role": "user",
        "is_active": True,
        "anonymized_at": None,
        "credential_version": 3,
    }
    values.update(overrides)
    return User(**values)


def _link(user: User, **overrides: Any) -> AccountPasswordToken:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "user_id": user.id,
        "purpose": "invite",
        "token_hash": "0" * 64,
        "expires_at": NOW + timedelta(minutes=30),
        "used_at": None,
        "invalidated_at": None,
        "created_at": NOW,
    }
    values.update(overrides)
    return AccountPasswordToken(**values)


@dataclass
class Recorder:
    """Session, repository, hasher and session-service doubles sharing one event log."""

    user: User = field(default_factory=_user)
    link: AccountPasswordToken | None = None
    known: bool = True
    usable: bool = True
    fail_revoke: bool = False
    events: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        if self.link is None:
            self.link = _link(self.user)

    def wire(self, db: AsyncSession) -> None:
        """Note the real session's ``commit`` and ``rollback`` in the event log."""
        commit, rollback = db.commit, db.rollback

        async def noted_commit() -> None:
            self.events.append("commit")
            await commit()

        async def noted_rollback() -> None:
            self.events.append("rollback")
            await rollback()
            await db.refresh(self.user)

        vars(db).update(commit=noted_commit, rollback=noted_rollback)

    async def flush(self) -> None:
        self.events.append("flush")

    async def hash(self, raw: str) -> str:
        self.events.append("hash")
        return HASHED

    async def get_with_user(self, token_hash: str) -> tuple[AccountPasswordToken, User] | None:
        self.events.append("get_with_user")
        assert self.link is not None
        return (self.link, self.user) if self.known else None

    async def use_if_usable(
        self, account: LockedAccount, token_id: uuid.UUID, now: datetime
    ) -> bool:
        self.events.append("use_if_usable")
        return self.usable

    async def set_password(self, account: LockedAccount, new_hash: str, *, bump: bool) -> None:
        account.user.hashed_password = new_hash
        if bump:
            account.user.credential_version += 1
        await self.flush()

    async def invalidate_open_for_user(self, account: LockedAccount, now: datetime) -> int:
        self.events.append("invalidate_open_for_user")
        return 0

    async def delete_for_user(self, account: LockedAccount) -> int:
        self.events.append("delete_for_user")
        return 1

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        self.events.append("revoke_all")
        if self.fail_revoke:
            raise RuntimeError("revocation failed")
        return 1


@pytest.fixture
async def db(account_db: AsyncSession, migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session
        await session.rollback()


async def _service(recorder: Recorder, db: AsyncSession) -> PasswordLinkService:
    db.add(recorder.user)
    await db.commit()
    recorder.wire(db)
    double = cast(Any, recorder)
    return PasswordLinkService(
        db,
        sessions=double,
        hasher=double,
        tokens=double,
        users=double,
        email_changes=double,
    )


async def test_redeem_hashes_first_then_writes_in_order_and_commits_once(db: AsyncSession) -> None:
    recorder = Recorder()

    data = await (await _service(recorder, db)).redeem("raw-value", CANDIDATE, NOW)

    assert data.purpose == "invite"
    assert recorder.events == [
        "hash",
        "get_with_user",
        "use_if_usable",
        "flush",
        "invalidate_open_for_user",
        "delete_for_user",
        "revoke_all",
        "commit",
    ]
    assert recorder.user.hashed_password == HASHED
    assert recorder.user.credential_version == 4


@pytest.mark.parametrize(
    "recorder",
    [
        Recorder(known=False),
        Recorder(usable=False),
        Recorder(user=_user(is_active=False)),
        Recorder(user=_user(anonymized_at=NOW)),
    ],
    ids=["unknown", "not-usable", "disabled", "anonymised"],
)
async def test_redeem_refuses_after_hashing_and_rolls_back(
    db: AsyncSession, recorder: Recorder
) -> None:
    version = recorder.user.credential_version

    with pytest.raises(LinkUnusableError):
        await (await _service(recorder, db)).redeem("raw-value", CANDIDATE, NOW)

    assert recorder.events[0] == "hash"
    assert recorder.events[-1] == "rollback"
    assert "commit" not in recorder.events
    assert "revoke_all" not in recorder.events
    assert recorder.user.credential_version == version


async def test_redeem_rolls_back_and_reraises_when_a_later_step_fails(db: AsyncSession) -> None:
    recorder = Recorder(fail_revoke=True)

    with pytest.raises(RuntimeError, match="revocation failed"):
        await (await _service(recorder, db)).redeem("raw-value", CANDIDATE, NOW)

    assert recorder.events[-2:] == ["revoke_all", "rollback"]
    assert "commit" not in recorder.events


async def test_check_only_reads(db: AsyncSession) -> None:
    recorder = Recorder()

    data = await (await _service(recorder, db)).check("raw-value", NOW)

    assert data.purpose == "invite"
    assert recorder.events == ["get_with_user"]


@pytest.mark.parametrize(
    "recorder",
    [
        Recorder(known=False),
        Recorder(user=_user(is_active=False)),
        Recorder(user=_user(anonymized_at=NOW)),
    ],
    ids=["unknown", "disabled", "anonymised"],
)
async def test_check_refuses_an_unknown_link_or_an_account_that_may_not_sign_in(
    db: AsyncSession, recorder: Recorder
) -> None:
    with pytest.raises(LinkUnusableError):
        await (await _service(recorder, db)).check("raw-value", NOW)

    assert recorder.events == ["get_with_user"]


@pytest.mark.parametrize(
    "overrides",
    [
        {"used_at": NOW - timedelta(minutes=1)},
        {"invalidated_at": NOW - timedelta(minutes=1)},
        {"expires_at": NOW},
    ],
    ids=["used", "invalidated", "expired-at-now"],
)
async def test_check_refuses_a_closed_or_expired_link(
    db: AsyncSession, overrides: dict[str, datetime]
) -> None:
    user = _user()
    recorder = Recorder(user=user, link=_link(user, **overrides))

    with pytest.raises(LinkUnusableError):
        await (await _service(recorder, db)).check("raw-value", NOW)


async def test_check_accepts_a_link_one_microsecond_before_it_expires(db: AsyncSession) -> None:
    user = _user()
    recorder = Recorder(user=user, link=_link(user, expires_at=NOW + timedelta(microseconds=1)))

    assert (await (await _service(recorder, db)).check("raw-value", NOW)).purpose == "invite"
