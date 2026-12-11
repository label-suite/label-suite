"""Router unit tests for ``POST /api/v1/password-reset-requests`` (task 2.4, design D4).

Spec ``password-reset`` "申請端點一律回相同的受理回應" → "信在回應送出之後才排入", verified
only here: the production app is assembled with ``create_app`` and the service dependency
is replaced by a ``PasswordResetService`` over recording doubles, so the real router and
the real ``deliver`` run. A wrapper around the ASGI ``send`` notes when the last response
body chunk leaves; ``enqueue`` must come after it. When no mail is due the router still
hands ``deliver(None)`` to ``BackgroundTasks`` once, so both paths do the same work on the
router. The integration tests do not check the timing (design D4).
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, cast

import httpx
import pytest
from fastapi import FastAPI
from starlette.types import Message, Receive, Scope, Send

from app.mail import DispatchStatus, MailDispatch, MailMessage
from app.main import create_app
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import LockedAccount
from app.modules.account.service import (
    PasswordResetMailComposer,
    PasswordResetPolicy,
    PasswordResetService,
    PendingResetMail,
    get_password_reset_service,
)
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import make_test_settings

PATH = "/api/v1/password-reset-requests"
EMAIL = "owner@example.com"


@dataclass
class Recorder:
    """Shared event log of the doubles and the ASGI ``send`` wrapper."""

    account: User | None = None
    events: list[str] = field(default_factory=list)
    delivered: list[PendingResetMail | None] = field(default_factory=list)

    async def commit(self) -> None:
        self.events.append("commit")

    async def rollback(self) -> None:
        self.events.append("rollback")

    async def get_by_email(self, normalized: str) -> User | None:
        return self.account

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        if self.account is None:
            return None
        return LockedAccount(
            id=user_id, user=self.account, session=cast(Any, self), transaction=cast(Any, None)
        )

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        return self.account

    async def purge_before(self, before: datetime) -> int:
        return 0

    async def count_since(self, normalized_email: str, since: datetime) -> int:
        return 0

    async def invalidate_open_for_user_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        return 0

    async def invalidate_open_for_user(self, account: LockedAccount, now: datetime) -> int:
        return 0

    def add(self, *rows: object) -> None:
        return None

    def add_by_user_id(self, row: AccountPasswordToken) -> None:
        return None

    async def enqueue(self, message: MailMessage) -> MailDispatch:
        self.events.append("enqueue")
        return MailDispatch(DispatchStatus.QUEUED, "mail-1")


class RecordingService(PasswordResetService):
    """The real service over the recorder, noting every ``deliver`` call."""

    def __init__(self, recorder: Recorder) -> None:
        super().__init__(
            cast(Any, recorder),
            policy=PasswordResetPolicy(),
            composer=PasswordResetMailComposer("https://labels.example.test"),
            mail=cast(Any, recorder),
            users=cast(Any, recorder),
            requests=cast(Any, recorder),
            tokens=cast(Any, recorder),
            gate=AccountWriteGate(cast(Any, recorder), lock=cast(Any, recorder)),
        )
        self._recorder = recorder

    async def deliver(self, pending: PendingResetMail | None) -> None:
        self._recorder.events.append("deliver")
        self._recorder.delivered.append(pending)
        await super().deliver(pending)


def _app(tmp_path: Path, recorder: Recorder) -> FastAPI:
    app = create_app(make_test_settings(tmp_path))
    app.dependency_overrides[get_password_reset_service] = lambda: RecordingService(recorder)
    return app


def _noting_response_end(app: FastAPI, recorder: Recorder) -> Any:
    async def wrapped(scope: Scope, receive: Receive, send: Send) -> None:
        async def noting_send(message: Message) -> None:
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                recorder.events.append("response_sent")

        await app(scope, receive, noting_send)

    return wrapped


@pytest.fixture
async def recorder_client(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, Recorder]]:
    recorder = Recorder()
    transport = httpx.ASGITransport(app=_noting_response_end(_app(tmp_path, recorder), recorder))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http, recorder


def _active() -> User:
    return User(
        id=uuid.uuid4(),
        email=EMAIL,
        name="帳號本人",
        hashed_password=None,
        role="user",
        is_active=True,
    )


async def test_the_mail_is_queued_only_after_the_response_was_sent(
    recorder_client: tuple[httpx.AsyncClient, Recorder],
) -> None:
    http, recorder = recorder_client
    recorder.account = _active()

    response = await http.post(PATH, json={"email": EMAIL})

    assert response.status_code == 202
    assert recorder.events == ["commit", "response_sent", "deliver", "enqueue"]
    [pending] = recorder.delivered
    assert pending is not None and pending.to == EMAIL


async def test_without_an_account_deliver_is_still_scheduled_once_with_none(
    recorder_client: tuple[httpx.AsyncClient, Recorder],
) -> None:
    http, recorder = recorder_client

    response = await http.post(PATH, json={"email": "nobody@example.com"})

    assert response.status_code == 202
    assert recorder.events == ["commit", "response_sent", "deliver"]
    assert recorder.delivered == [None]


async def test_the_response_is_the_empty_envelope_without_cookie_or_location(
    recorder_client: tuple[httpx.AsyncClient, Recorder],
) -> None:
    http, recorder = recorder_client
    recorder.account = _active()

    response = await http.post(PATH, json={"email": EMAIL})

    envelope = response.json()
    assert (envelope["success"], envelope["data"]) == (True, {})
    assert "set-cookie" not in response.headers
    assert "location" not in response.headers


async def test_an_invalid_body_is_refused_before_the_service_runs(
    recorder_client: tuple[httpx.AsyncClient, Recorder],
) -> None:
    http, recorder = recorder_client

    response = await http.post(PATH, json={"email": "   "})

    assert response.status_code == 422
    assert recorder.events == ["response_sent"]
