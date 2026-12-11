"""Unit tests for ``PasswordResetService`` with recording doubles (task 2.4, design D4).

Spec ``password-reset`` "申請端點一律回相同的受理回應" and "哪些帳號會收到重設密碼信" at the
service layer. Seven cases - an active account, no account, an inactive account, an
anonymised account, a Google-only account, an invitee without a password, and a blocked
request - make the same calls for steps 1-5 and 8 (purge, one account lookup, one
count, one request row, one commit); only steps 6 and 7 (invalidate, new link) differ,
and only an account that may sign in gets a ``PendingResetMail``. A blocked request
stops after the count and commits the purge. ``request`` never queues mail; ``deliver``
does, once, and never touches the database (design D3). No wall-clock time is measured.
"""

import logging
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.tokens import hash_token
from app.mail import DispatchStatus, MailDispatch, MailMessage, MailQueueUnavailableError
from app.modules.account.models import AccountPasswordResetRequest, AccountPasswordToken, User
from app.modules.account.repository import LockedAccount
from app.modules.account.service import (
    PasswordResetMailComposer,
    PasswordResetPolicy,
    PasswordResetService,
    PendingResetMail,
)
from app.modules.account.service.account_gate import AccountWriteGate

NOW = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
BASE = "https://labels.example.test"
EMAIL = "owner@example.com"
LOGGER = "app.modules.account.service.password_reset"
LINK_VALUE = "link-value"
CANARY = "CANARY-value"

COMMON = ["purge_before", "get_by_email", "count_since", "add_request", "commit"]
LINK_STEPS = ["lock", "get_by_id", "invalidate_open_for_user", "add_token"]
ELIGIBLE = ["active", "google_only", "invitee"]
INELIGIBLE = ["none", "inactive", "anonymized"]


def _account(kind: str) -> User | None:
    if kind == "none":
        return None
    return User(
        id=uuid.uuid4(),
        email=EMAIL,
        name="帳號本人",
        hashed_password=None if kind in {"google_only", "invitee"} else "$argon2id$existing",
        role="user",
        is_active=kind != "inactive",
        anonymized_at=NOW - timedelta(days=1) if kind == "anonymized" else None,
        google_subject="google-sub" if kind == "google_only" else None,
    )


@dataclass
class Doubles:
    """Every collaborator of ``PasswordResetService``, writing one shared call log."""

    account: User | None = None
    count: int = 0
    dispatch: MailDispatch | Exception = field(
        default_factory=lambda: MailDispatch(DispatchStatus.QUEUED, "mail-1")
    )
    commit_errors: list[Exception] = field(default_factory=list)
    calls: list[str] = field(default_factory=list)
    arguments: dict[str, Any] = field(default_factory=dict)
    requests_added: list[AccountPasswordResetRequest] = field(default_factory=list)
    links_added: list[AccountPasswordToken] = field(default_factory=list)
    mails: list[MailMessage] = field(default_factory=list)
    unsent: list[tuple[str, str]] = field(default_factory=list)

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

    locked: LockedAccount | None = None

    # --- MailService ---
    async def enqueue(self, message: MailMessage) -> MailDispatch:
        self.calls.append("enqueue")
        self.mails.append(message)
        if isinstance(self.dispatch, Exception):
            raise self.dispatch
        return self.dispatch

    # --- record_unsent_link ---
    def record_unsent_link(self, kind: str, link: str) -> None:
        self.calls.append("record_unsent_link")
        self.unsent.append((kind, link))


class RequestsDouble:
    """``PasswordResetRequestRepository`` writing to the shared log."""

    def __init__(self, doubles: Doubles) -> None:
        self._d = doubles

    async def purge_before(self, before: datetime) -> int:
        self._d.calls.append("purge_before")
        self._d.arguments["purge_before"] = before
        return 0

    async def count_since(self, normalized_email: str, since: datetime) -> int:
        self._d.calls.append("count_since")
        self._d.arguments["count_since"] = (normalized_email, since)
        return self._d.count

    def add(self, row: AccountPasswordResetRequest) -> None:
        self._d.calls.append("add_request")
        self._d.requests_added.append(row)


class LockDouble:
    """``AccountRowLock`` writing to the shared log: the lock, then the re-read."""

    def __init__(self, doubles: Doubles) -> None:
        self._d = doubles

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        self._d.calls.append("lock")
        if self._d.account is None:
            return None
        self._d.calls.append("get_by_id")
        self._d.locked = LockedAccount(
            id=user_id,
            user=self._d.account,
            session=cast(Any, self._d),
            transaction=cast(Any, None),
        )
        return self._d.locked


class TokensDouble:
    """``PasswordTokenRepository`` writing to the shared log."""

    def __init__(self, doubles: Doubles) -> None:
        self._d = doubles

    async def invalidate_open_for_user_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        self._d.calls.append("invalidate_open_for_user")
        self._d.arguments["invalidate_open_for_user"] = (user_id, now)
        return 1

    async def invalidate_open_for_user(self, account: LockedAccount, now: datetime) -> int:
        self._d.calls.append("invalidate_open_for_user")
        self._d.arguments["invalidate_open_for_user"] = (account, now)
        return 1

    def add_by_user_id(self, row: AccountPasswordToken) -> None:
        self._d.calls.append("add_token")
        self._d.links_added.append(row)

    def add(self, account: LockedAccount, row: AccountPasswordToken) -> None:
        self._d.calls.append("add_token")
        self._d.links_added.append(row)


def _service(doubles: Doubles, base: str | None = BASE) -> PasswordResetService:
    return PasswordResetService(
        cast(Any, doubles),
        policy=PasswordResetPolicy(),
        composer=PasswordResetMailComposer(base),
        mail=cast(Any, doubles),
        users=cast(Any, doubles),
        requests=cast(Any, RequestsDouble(doubles)),
        tokens=cast(Any, TokensDouble(doubles)),
        unsent_link=doubles.record_unsent_link,
        gate=AccountWriteGate(cast(Any, doubles), lock=cast(Any, LockDouble(doubles))),
    )


def _without_link_steps(calls: list[str]) -> list[str]:
    return [c for c in calls if c not in LINK_STEPS]


# --- the request: seven cases ----------------------------------------------------------


@pytest.mark.parametrize("kind", ELIGIBLE + INELIGIBLE)
async def test_every_account_state_runs_the_same_common_steps(kind: str) -> None:
    doubles = Doubles(account=_account(kind))

    outcome = await _service(doubles).request(EMAIL, NOW)

    assert _without_link_steps(doubles.calls) == COMMON
    assert outcome.data.model_dump(by_alias=True) == {}


@pytest.mark.parametrize("kind", ELIGIBLE)
async def test_an_account_that_may_sign_in_gets_a_new_link_and_a_pending_mail(kind: str) -> None:
    account = _account(kind)
    assert account is not None
    doubles = Doubles(account=account)

    outcome = await _service(doubles).request(EMAIL, NOW)

    assert doubles.calls == [
        "purge_before",
        "get_by_email",
        "count_since",
        "add_request",
        "lock",
        "get_by_id",
        "invalidate_open_for_user",
        "add_token",
        "commit",
    ]
    assert outcome.pending is not None
    [link] = doubles.links_added
    assert (link.user_id, link.purpose) == (account.id, "reset")
    assert (link.expires_at, link.created_at) == (NOW + timedelta(minutes=30), NOW)
    assert (link.used_at, link.invalidated_at) == (None, None)
    assert link.token_hash == hash_token(outcome.pending.raw_token)
    assert outcome.pending.to == EMAIL
    assert doubles.locked is not None and doubles.locked.id == account.id
    assert doubles.arguments["invalidate_open_for_user"] == (doubles.locked, NOW)


@pytest.mark.parametrize("kind", INELIGIBLE)
async def test_no_account_or_one_that_may_not_sign_in_gets_no_link(kind: str) -> None:
    doubles = Doubles(account=_account(kind))

    outcome = await _service(doubles).request(EMAIL, NOW)

    assert doubles.calls == COMMON
    assert outcome.pending is None
    assert doubles.links_added == []


async def test_a_blocked_request_commits_only_the_purge_and_queues_nothing() -> None:
    doubles = Doubles(account=_account("active"), count=5)

    outcome = await _service(doubles).request(EMAIL, NOW)

    assert doubles.calls == ["purge_before", "get_by_email", "count_since", "commit"]
    assert outcome.pending is None
    assert outcome.data.model_dump(by_alias=True) == {}
    assert doubles.requests_added == []


async def test_four_earlier_requests_still_leave_room_for_a_fifth() -> None:
    doubles = Doubles(account=None, count=4)

    await _service(doubles).request(EMAIL, NOW)

    assert doubles.calls == COMMON


async def test_the_email_is_normalised_and_the_window_is_one_hour() -> None:
    doubles = Doubles(account=None)

    await _service(doubles).request("  Owner@Example.COM ", NOW)

    window_start = NOW - timedelta(hours=1)
    assert doubles.arguments["get_by_email"] == EMAIL
    assert doubles.arguments["purge_before"] == window_start
    assert doubles.arguments["count_since"] == (EMAIL, window_start)
    [row] = doubles.requests_added
    assert (row.email, row.created_at) == (EMAIL, NOW)


async def test_an_email_too_long_once_normalised_does_nothing() -> None:
    doubles = Doubles(account=None)

    outcome = await _service(doubles).request("a" * 243 + "@example.com", NOW)

    assert doubles.calls == []
    assert outcome.pending is None
    assert outcome.data.model_dump(by_alias=True) == {}


async def test_request_never_queues_mail() -> None:
    doubles = Doubles(account=_account("active"))

    await _service(doubles).request(EMAIL, NOW)

    assert "enqueue" not in doubles.calls and doubles.mails == []


async def test_a_colliding_link_is_redone_once_from_the_purge() -> None:
    doubles = Doubles(account=_account("active"), commit_errors=[IntegrityError("x", {}, None)])

    outcome = await _service(doubles).request(EMAIL, NOW)

    attempt = COMMON[:4] + LINK_STEPS + ["commit"]
    assert doubles.calls == [*attempt, "rollback", *attempt]
    assert outcome.pending is not None
    assert outcome.pending.raw_token != ""
    assert doubles.links_added[-1].token_hash == hash_token(outcome.pending.raw_token)


async def test_a_second_collision_is_raised_after_a_rollback() -> None:
    errors: list[Exception] = [IntegrityError("x", {}, None), IntegrityError("y", {}, None)]
    doubles = Doubles(account=_account("active"), commit_errors=errors)

    with pytest.raises(IntegrityError):
        await _service(doubles).request(EMAIL, NOW)

    assert doubles.calls.count("commit") == 2
    assert doubles.calls[-1] == "rollback"


# --- deliver ---------------------------------------------------------------------------


async def test_deliver_without_a_pending_mail_does_nothing() -> None:
    doubles = Doubles()

    await _service(doubles).deliver(None)

    assert doubles.calls == []


async def test_deliver_queues_the_reset_mail_once() -> None:
    doubles = Doubles()

    await _service(doubles).deliver(PendingResetMail(to=EMAIL, raw_token=LINK_VALUE))

    assert doubles.calls == ["enqueue"]
    [mail] = doubles.mails
    assert (mail.to, mail.kind) == (EMAIL, "password_reset")
    assert f"{BASE}/account/reset-password#token=link-value" in mail.text


@pytest.mark.parametrize(
    ("base", "expected"),
    [
        (BASE, f"{BASE}/account/reset-password#token=link-value"),
        (None, "/account/reset-password#token=link-value"),
    ],
    ids=["public_base_url", "no_public_base_url"],
)
async def test_without_a_mail_service_the_link_goes_to_the_unsent_channel(
    base: str | None, expected: str
) -> None:
    doubles = Doubles(dispatch=MailDispatch(DispatchStatus.NOT_CONFIGURED, None))

    await _service(doubles, base).deliver(PendingResetMail(to=EMAIL, raw_token=LINK_VALUE))

    assert doubles.calls == ["enqueue", "record_unsent_link"]
    assert doubles.unsent == [("password_reset", expected)]


async def test_a_refused_queue_is_logged_without_the_recipient_or_the_link(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    doubles = Doubles(dispatch=MailQueueUnavailableError())

    await _service(doubles).deliver(PendingResetMail(to=EMAIL, raw_token=CANARY))

    assert doubles.calls == ["enqueue"]
    records = [r for r in caplog.records if r.name == LOGGER]
    assert [r.levelno for r in records] == [logging.WARNING]
    message = records[0].getMessage()
    assert "kind=password_reset" in message
    assert CANARY not in message and EMAIL not in message
