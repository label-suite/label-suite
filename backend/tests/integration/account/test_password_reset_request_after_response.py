"""``POST /api/v1/password-reset-requests`` queues its mail only after the response (both tiers).

Spec ``password-reset`` "申請端點一律回相同的受理回應" → "信在回應送出之後才排入". The app
is the production ``create_app`` with its real router, service, account write gate,
database and ``MailService``; nothing in ``app`` is replaced (T4). The order is observed
only at third-party boundaries, each wrapped to note an event: a SQLAlchemy
``after_commit`` listener (``commit``), the ASGI ``send`` (``response_sent`` once the last
body chunk leaves), ``starlette.background.BackgroundTask.__call__`` for the router's
``deliver`` task (``deliver``, with its argument), and ``kombu.Producer.publish``
(``enqueue``; nothing reaches a broker). When no mail is due the router still hands
``deliver(None)`` to ``BackgroundTasks`` once, so both paths do the same work.
"""

from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
import kombu
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask
from starlette.types import Message, Receive, Scope, Send

from app.main import create_app
from app.modules.account.service import PendingResetMail
from tests.factories.accounts import add_user
from tests.support.registration import mail_settings

pytestmark = pytest.mark.integration

PATH = "/api/v1/password-reset-requests"
EMAIL = "owner@example.com"


@dataclass
class Recorder:
    """The events noted at the third-party boundaries, in order."""

    events: list[str] = field(default_factory=list)
    delivered: list[PendingResetMail | None] = field(default_factory=list)

    def on_commit(self, _session: Session) -> None:
        self.events.append("commit")


def _noting_background(recorder: Recorder, monkeypatch: pytest.MonkeyPatch) -> None:
    original = BackgroundTask.__call__

    async def noted(task: BackgroundTask) -> None:
        if getattr(task.func, "__name__", "") == "deliver":
            recorder.events.append("deliver")
            recorder.delivered.append(task.args[0])
        await original(task)

    monkeypatch.setattr(BackgroundTask, "__call__", noted)


def _noting_publish(recorder: Recorder, monkeypatch: pytest.MonkeyPatch) -> None:
    def publish(_producer: kombu.Producer, _body: Any, **_kwargs: Any) -> None:
        recorder.events.append("enqueue")

    monkeypatch.setattr(kombu.Producer, "publish", publish)


def _noting_response_end(app: FastAPI, recorder: Recorder) -> Any:
    async def wrapped(scope: Scope, receive: Receive, send: Send) -> None:
        async def noting_send(message: Message) -> None:
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                recorder.events.append("response_sent")

        await app(scope, receive, noting_send)

    return wrapped


@pytest.fixture
def recorder(monkeypatch: pytest.MonkeyPatch) -> Iterator[Recorder]:
    noted = Recorder()
    _noting_background(noted, monkeypatch)
    _noting_publish(noted, monkeypatch)
    yield noted
    if event.contains(Session, "after_commit", noted.on_commit):
        event.remove(Session, "after_commit", noted.on_commit)


@pytest.fixture
async def recorder_client(
    tmp_path: Path, migrated_engine: AsyncEngine, account_db: AsyncSession, recorder: Recorder
) -> AsyncIterator[tuple[httpx.AsyncClient, Recorder]]:
    app = create_app(mail_settings(tmp_path))
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=_noting_response_end(app, recorder))
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            event.listen(Session, "after_commit", recorder.on_commit)
            yield http, recorder


async def _active(db: AsyncSession, recorder: Recorder) -> None:
    """Store an active account without a local password; its commit is not noted."""
    event.remove(Session, "after_commit", recorder.on_commit)
    await add_user(db, email=EMAIL, name="帳號本人", plain=None)
    event.listen(Session, "after_commit", recorder.on_commit)


async def test_the_mail_is_queued_only_after_the_response_was_sent(
    recorder_client: tuple[httpx.AsyncClient, Recorder], account_db: AsyncSession
) -> None:
    http, recorder = recorder_client
    await _active(account_db, recorder)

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
    recorder_client: tuple[httpx.AsyncClient, Recorder], account_db: AsyncSession
) -> None:
    http, recorder = recorder_client
    await _active(account_db, recorder)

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
