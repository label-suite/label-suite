"""Helpers for the self-registration integration tests (self-register tasks 3.3, 4.2).

The app is the production assembly with a mail service configured; queued mail is caught
by ``PublishSpy`` at ``kombu.Producer.publish`` (third-party code only, testing-agent-rules
T6), so the real ``MailService`` runs and nothing reaches Redis or the provider.
"""

import json
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.mail import MailMessage
from app.modules.account.models import AccountRegistrationRequest, User
from tests.conftest import make_test_settings
from tests.support.mail import CLOSED_PORT_REDIS_URL, SENDER, PublishSpy

REGISTRATIONS_PATH = "/api/v1/registrations"
VERIFICATIONS_PATH = "/api/v1/registration-verifications"
PUBLIC_BASE_URL = "https://labels.example.test"
BODY: dict[str, str] = {"name": "王小明", "email": "user@example.com", "password": "Secret123"}


def mail_settings(tmp_path: Path, **overrides: Any) -> Settings:
    """Return the harness settings with a mail service and ``PUBLIC_BASE_URL`` configured."""
    values: dict[str, Any] = {
        "redis_url": CLOSED_PORT_REDIS_URL,
        "resend_api_key": SecretStr("re_test"),
        "mail_from": SENDER,
        "public_base_url": PUBLIC_BASE_URL,
    }
    values.update(overrides)
    # model_copy skips validation, so validate the result like a real start-up would.
    merged = make_test_settings(tmp_path).model_copy(update=values)
    return Settings.model_validate(merged.model_dump())


@asynccontextmanager
async def serve(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Run ``app``'s lifespan and yield a client talking to it in process."""
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http


def queued_mails(publish: PublishSpy) -> list[MailMessage]:
    """Return every mail handed to the ``send_mail`` task, in order."""
    return [
        MailMessage.from_task_payload(json.loads(json.dumps(body))[1]["payload"])
        for body, _ in publish.calls
    ]


def link_token(mail: MailMessage) -> str:
    """Return the raw token in the verification link of ``mail``."""
    found = re.search(r"#token=([A-Za-z0-9_-]+)", mail.text)
    assert found is not None, "the mail holds no verification link"
    return found.group(1)


async def submitted_token(
    http: httpx.AsyncClient, publish: PublishSpy, email: str = "user@example.com"
) -> str:
    """Submit ``BODY`` for ``email`` through the API and return the mailed link token."""
    response = await http.post(REGISTRATIONS_PATH, json={**BODY, "email": email})
    assert response.status_code == 202, response.text
    return link_token(queued_mails(publish)[-1])


async def registration_rows(db: AsyncSession) -> list[AccountRegistrationRequest]:
    """Return every registration request, freshly read, oldest first."""
    result = await db.execute(
        select(AccountRegistrationRequest)
        .order_by(AccountRegistrationRequest.created_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def user_count(db: AsyncSession) -> int:
    """Return how many accounts exist."""
    return int((await db.execute(select(func.count()).select_from(User))).scalar_one())


def masked(response: httpx.Response, *values: str) -> bytes:
    """Return the body with ``timestamp``, ``traceId`` and each of ``values`` blanked."""
    body = response.content
    envelope = response.json()
    for value in (envelope["timestamp"], envelope["traceId"], *values):
        body = body.replace(json.dumps(value).encode(), b'"-"')
    return re.sub(rb"\s+", b"", body)
