"""Unit tests for ``PasswordLinkService`` over recording doubles (task 3.1, design D7).

The order of the steps is what this layer checks (system-design §用連結設定密碼：步驟與
交易): the new password is hashed before any write (clarification D17), the link is used
with the conditional update, the account is checked, the password and
``credential_version`` are written, the account's other links are invalidated, the
pending Email change is cancelled, every session is revoked and the transaction commits
once. ``check`` only reads. Any refusal or
failure rolls back and commits nothing. Whether the rollback really undoes the writes is
shown on both databases in ``tests/integration/account/test_password_link_service.py``.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest

from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import LockedAccount
from app.modules.account.service import LinkUnusableError, PasswordLinkService
from app.modules.account.service.account_gate import AccountWriteGate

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


class _Transaction:
    """The one open transaction of the ``Recorder`` session double."""

    parent = None
    is_active = True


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
        self.transaction = _Transaction()

    def get_transaction(self) -> "_Transaction":
        return self.transaction

    def get_nested_transaction(self) -> None:
        return None

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount:
        return LockedAccount(user_id, self.user, cast(Any, self), cast(Any, self.transaction))

    async def commit(self) -> None:
        self.events.append("commit")

    async def rollback(self) -> None:
        self.events.append("rollback")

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

    async def invalidate_open_for_user_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        self.events.append("invalidate_open_for_user")
        return 0

    async def revoke_all_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        self.events.append("revoke_all")
        if self.fail_revoke:
            raise RuntimeError("revocation failed")
        return 1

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


def _service(recorder: Recorder) -> PasswordLinkService:
    double = cast(Any, recorder)
    return PasswordLinkService(
        double,
        sessions=double,
        hasher=double,
        tokens=double,
        email_changes=double,
        gate=AccountWriteGate(double, lock=double),
    )


async def test_redeem_hashes_first_then_writes_in_order_and_commits_once() -> None:
    recorder = Recorder()

    data = await _service(recorder).redeem("raw-value", CANDIDATE, NOW)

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
async def test_redeem_refuses_after_hashing_and_rolls_back(recorder: Recorder) -> None:
    version = recorder.user.credential_version

    with pytest.raises(LinkUnusableError):
        await _service(recorder).redeem("raw-value", CANDIDATE, NOW)

    assert recorder.events[0] == "hash"
    assert recorder.events[-1] == "rollback"
    assert "commit" not in recorder.events
    assert "revoke_all" not in recorder.events
    assert recorder.user.credential_version == version


async def test_redeem_rolls_back_and_reraises_when_a_later_step_fails() -> None:
    recorder = Recorder(fail_revoke=True)

    with pytest.raises(RuntimeError, match="revocation failed"):
        await _service(recorder).redeem("raw-value", CANDIDATE, NOW)

    assert recorder.events[-2:] == ["revoke_all", "rollback"]
    assert "commit" not in recorder.events


async def test_check_only_reads() -> None:
    recorder = Recorder()

    data = await _service(recorder).check("raw-value", NOW)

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
    recorder: Recorder,
) -> None:
    with pytest.raises(LinkUnusableError):
        await _service(recorder).check("raw-value", NOW)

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
async def test_check_refuses_a_closed_or_expired_link(overrides: dict[str, datetime]) -> None:
    user = _user()
    recorder = Recorder(user=user, link=_link(user, **overrides))

    with pytest.raises(LinkUnusableError):
        await _service(recorder).check("raw-value", NOW)


async def test_check_accepts_a_link_one_microsecond_before_it_expires() -> None:
    user = _user()
    recorder = Recorder(user=user, link=_link(user, expires_at=NOW + timedelta(microseconds=1)))

    assert (await _service(recorder).check("raw-value", NOW)).purpose == "invite"
