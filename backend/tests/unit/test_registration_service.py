"""Unit tests for ``RegistrationService.submit`` with recording doubles (task 3.3, design D4).

Spec ``self-registration`` "兩條 Email 路徑的回應與工作量相同" at the service layer: an
Email with an active account, with an inactive account, with a Google-only account and
with no account all make the same calls in the same order (purge, one account lookup,
one real hash, one count, one invalidation, one insert, one commit, one enqueue); only
the composer method differs. The same holds when the hourly limit stops a submission
and when the queue refuses the mail. No wall-clock time is measured (system-design T10).
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.tokens import hash_token
from app.mail import DispatchStatus, MailDispatch, MailMessage, MailQueueUnavailableError
from app.modules.account.models import AccountRegistrationRequest, User
from app.modules.account.schemas import RegistrationAcceptedData
from app.modules.account.service import (
    RegistrationMailComposer,
    RegistrationPolicy,
    RegistrationQueueUnavailableError,
    RegistrationService,
    RegistrationUnavailableError,
)

NOW = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
BASE = "https://labels.example.test"
HASH = "$argon2id$v=19$stand-in"

WORK = [
    "purge_expired",
    "get_by_email",
    "hash",
    "count_since",
    "invalidate_open_for_email",
    "add",
    "commit",
    "enqueue",
]


def _account(kind: str) -> User | None:
    if kind == "none":
        return None
    return User(
        id=uuid.uuid4(),
        email="user@example.com",
        name="既有的人",
        hashed_password=None if kind == "google_only" else "$argon2id$existing",
        role="user",
        is_active=kind != "inactive",
        google_subject="google-sub" if kind == "google_only" else None,
    )


@dataclass
class Doubles:
    """Every collaborator of ``submit``, writing one shared call log."""

    account: User | None = None
    count: int = 0
    count_after_collision: int | None = None
    dispatch: MailDispatch | Exception = field(
        default_factory=lambda: MailDispatch(DispatchStatus.QUEUED, "mail-1")
    )
    commit_errors: list[Exception] = field(default_factory=list)
    calls: list[str] = field(default_factory=list)
    composed: list[str] = field(default_factory=list)
    added: list[AccountRegistrationRequest] = field(default_factory=list)
    deleted: list[uuid.UUID] = field(default_factory=list)
    mails: list[MailMessage] = field(default_factory=list)
    arguments: dict[str, Any] = field(default_factory=dict)

    # --- AsyncSession ---
    async def commit(self) -> None:
        self.calls.append("commit")
        if self.commit_errors:
            raise self.commit_errors.pop(0)

    async def rollback(self) -> None:
        self.calls.append("rollback")

    # --- UserRepository ---
    async def get_by_email(self, normalized: str) -> User | None:
        self.calls.append("get_by_email")
        self.arguments["get_by_email"] = normalized
        return self.account

    # --- PasswordHasher ---
    async def hash(self, raw: str) -> str:
        self.calls.append("hash")
        self.arguments["hash"] = raw
        return HASH

    # --- RegistrationRequestRepository ---
    async def purge_expired(self, before: datetime) -> int:
        self.calls.append("purge_expired")
        self.arguments["purge_expired"] = before
        return 0

    async def count_since(self, normalized_email: str, since: datetime) -> int:
        self.calls.append("count_since")
        self.arguments["count_since"] = (normalized_email, since)
        if self.count_after_collision is not None and "rollback" in self.calls:
            return self.count_after_collision
        return self.count

    async def invalidate_open_for_email(self, normalized_email: str, now: datetime) -> int:
        self.calls.append("invalidate_open_for_email")
        self.arguments["invalidate_open_for_email"] = (normalized_email, now)
        return 0

    def add(self, row: AccountRegistrationRequest) -> None:
        self.calls.append("add")
        self.added.append(row)

    async def delete(self, request_id: uuid.UUID) -> None:
        self.calls.append("delete")
        self.deleted.append(request_id)

    # --- MailService ---
    async def enqueue(self, message: MailMessage) -> MailDispatch:
        self.calls.append("enqueue")
        self.mails.append(message)
        if isinstance(self.dispatch, Exception):
            raise self.dispatch
        return self.dispatch


class RecordingComposer(RegistrationMailComposer):
    """The real composer, noting which mail it was asked for."""

    def __init__(self, doubles: Doubles) -> None:
        super().__init__(BASE)
        self._doubles = doubles

    def verification(self, to: str, name: str, link: str) -> MailMessage:
        self._doubles.composed.append("verification")
        return super().verification(to, name, link)

    def existing_account(self, to: str) -> MailMessage:
        self._doubles.composed.append("existing_account")
        return super().existing_account(to)


def _service(doubles: Doubles, policy: RegistrationPolicy | None = None) -> RegistrationService:
    stand_in = cast(Any, doubles)
    return RegistrationService(
        stand_in,
        policy=policy or RegistrationPolicy(),
        sessions=stand_in,
        composer=RecordingComposer(doubles),
        mail=stand_in,
        hasher=stand_in,
        users=stand_in,
        requests=stand_in,
    )


async def _submit(doubles: Doubles, email: str = "user@example.com") -> RegistrationAcceptedData:
    return await _service(doubles).submit("王小明", email, "Secret123", NOW)


ACCOUNTS = ["active", "inactive", "google_only", "none"]


@pytest.mark.parametrize("kind", ACCOUNTS)
async def test_every_email_path_makes_the_same_calls_in_the_same_order(kind: str) -> None:
    doubles = Doubles(account=_account(kind))

    result = await _submit(doubles)

    assert doubles.calls == WORK
    assert result == RegistrationAcceptedData(email="user@example.com")
    assert len(doubles.mails) == 1 and doubles.mails[0].kind == "registration"
    expected = "verification" if kind == "none" else "existing_account"
    assert doubles.composed == [expected]


async def test_only_the_composed_mail_differs_between_the_paths() -> None:
    logs = []
    for kind in ACCOUNTS:
        doubles = Doubles(account=_account(kind))
        await _submit(doubles)
        logs.append((doubles.calls, doubles.composed))

    assert {tuple(calls) for calls, _ in logs} == {tuple(WORK)}
    assert [composed for _, composed in logs] == [["existing_account"]] * 3 + [["verification"]]


async def test_the_inactive_and_the_google_only_account_get_the_same_mail() -> None:
    mails = []
    for kind in ("inactive", "google_only", "active"):
        doubles = Doubles(account=_account(kind))
        await _submit(doubles)
        mails.append(doubles.mails[0])

    assert mails[0] == mails[1] == mails[2]


@pytest.mark.parametrize("kind", ["active", "none"])
async def test_the_row_holds_the_normalised_email_the_hash_and_a_30_minute_link(
    kind: str,
) -> None:
    doubles = Doubles(account=_account(kind))

    await _submit(doubles, email=" User@Example.COM ")

    [row] = doubles.added
    assert doubles.arguments["get_by_email"] == "user@example.com"
    assert doubles.arguments["hash"] == "Secret123"
    assert (row.email, row.name, row.hashed_password) == ("user@example.com", "王小明", HASH)
    assert (row.created_at, row.expires_at) == (NOW, NOW + timedelta(minutes=30))
    assert (row.used_at, row.invalidated_at) == (None, None)
    assert isinstance(row.id, uuid.UUID)
    assert len(row.token_hash) == 64


async def test_the_verification_link_carries_the_token_whose_hash_was_stored() -> None:
    doubles = Doubles()

    await _submit(doubles)

    [row], [mail] = doubles.added, doubles.mails
    prefix = f"{BASE}/account/verify-email#token="
    token = mail.text.split(prefix, 1)[1].split()[0]
    assert hash_token(token) == row.token_hash


async def test_the_existing_account_path_stores_a_token_but_mails_no_link() -> None:
    doubles = Doubles(account=_account("active"))

    await _submit(doubles)

    assert len(doubles.added[0].token_hash) == 64
    assert "#token=" not in doubles.mails[0].text


async def test_the_window_and_the_purge_use_the_policy_and_the_given_now() -> None:
    doubles = Doubles()

    await _submit(doubles)

    assert doubles.arguments["purge_expired"] == NOW - timedelta(minutes=30)
    assert doubles.arguments["count_since"] == ("user@example.com", NOW - timedelta(hours=1))
    assert doubles.arguments["invalidate_open_for_email"] == ("user@example.com", NOW)


@pytest.mark.parametrize("kind", ["active", "none"])
async def test_the_sixth_submission_in_the_window_is_stopped_the_same_way(kind: str) -> None:
    doubles = Doubles(account=_account(kind), count=5)

    result = await _submit(doubles)

    assert doubles.calls == ["purge_expired", "get_by_email", "hash", "count_since", "commit"]
    assert result == RegistrationAcceptedData(email="user@example.com")
    assert (doubles.added, doubles.mails, doubles.composed) == ([], [], [])


async def test_the_fifth_submission_in_the_window_still_goes_out() -> None:
    doubles = Doubles(count=4)

    await _submit(doubles)

    assert doubles.calls == WORK


async def test_without_a_limit_nothing_is_counted() -> None:
    doubles = Doubles(count=99)

    await _service(doubles, RegistrationPolicy(max_per_window=None)).submit(
        "王小明", "user@example.com", "Secret123", NOW
    )

    assert "count_since" not in doubles.calls
    assert doubles.calls[-1] == "enqueue"


@pytest.mark.parametrize("kind", ["active", "none"])
@pytest.mark.parametrize(
    "dispatch",
    [MailQueueUnavailableError(), MailDispatch(DispatchStatus.NOT_CONFIGURED, None)],
    ids=["queue_unavailable", "not_configured"],
)
async def test_a_refused_mail_withdraws_the_row_the_same_way_on_both_paths(
    kind: str, dispatch: MailDispatch | Exception
) -> None:
    doubles = Doubles(account=_account(kind), dispatch=dispatch)

    with pytest.raises(RegistrationQueueUnavailableError):
        await _submit(doubles)

    assert doubles.calls == [*WORK, "delete", "commit"]
    assert doubles.deleted == [doubles.added[0].id]


async def test_a_collision_on_the_open_request_index_redoes_the_insert_once() -> None:
    collision = IntegrityError("INSERT", {}, Exception("unique"))
    doubles = Doubles(commit_errors=[collision])

    result = await _submit(doubles)

    assert doubles.calls == [
        *WORK[:6],
        "commit",
        "rollback",
        "count_since",
        "invalidate_open_for_email",
        "add",
        "commit",
        "enqueue",
    ]
    assert result == RegistrationAcceptedData(email="user@example.com")
    first, second = doubles.added
    assert first.id != second.id and first.token_hash != second.token_hash
    assert hash_token(doubles.mails[0].text.split("#token=", 1)[1].split()[0]) == second.token_hash


@pytest.mark.parametrize("kind", ["active", "none"])
async def test_a_collision_that_leaves_the_limit_reached_stops_before_the_retry(
    kind: str,
) -> None:
    collision = IntegrityError("INSERT", {}, Exception("unique"))
    doubles = Doubles(
        account=_account(kind), count=4, count_after_collision=5, commit_errors=[collision]
    )

    result = await _submit(doubles)

    assert doubles.calls == [
        *WORK[:6],
        "commit",
        "rollback",
        "count_since",
        "commit",
    ]
    assert result == RegistrationAcceptedData(email="user@example.com")
    assert len(doubles.added) == 1
    assert (doubles.mails, doubles.composed) == ([], [])


async def test_a_second_collision_is_an_internal_error_and_nothing_is_mailed() -> None:
    collision = IntegrityError("INSERT", {}, Exception("unique"))
    doubles = Doubles(commit_errors=[collision, collision])

    with pytest.raises(IntegrityError):
        await _submit(doubles)

    assert doubles.calls[-2:] == ["commit", "rollback"]
    assert "enqueue" not in doubles.calls


async def test_without_a_public_address_submit_refuses_before_any_work() -> None:
    doubles = Doubles()
    stand_in = cast(Any, doubles)
    service = RegistrationService(
        stand_in,
        policy=RegistrationPolicy(),
        sessions=stand_in,
        composer=None,
        mail=stand_in,
        hasher=stand_in,
        users=stand_in,
        requests=stand_in,
    )

    with pytest.raises(RegistrationUnavailableError):
        await service.submit("王小明", "user@example.com", "Secret123", NOW)

    assert doubles.calls == []
