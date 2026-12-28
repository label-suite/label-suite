"""Accepting task invitations in tests, at a chosen time (spec task-invitations).

``clock_at`` serves the services that judge or stamp an invitation with a fixed clock and counts
its readings; the routes, the authorization and the database stay the real ones. ``ACCEPTED``,
``LINK_INVALID`` and ``NOTHING_TO_SAY`` are the three answers of accepting. ``outcomes`` reads
the traces as committed, ``sent_codes`` the codes from the mails.
"""

import hashlib
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from typing import Annotated, Any

import httpx
from fastapi import Depends, FastAPI, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.db import get_db
from app.modules.task.models import TaskMemberInvitationTrace
from app.modules.task.service import (
    TaskInvitationAcceptanceService,
    TaskMemberService,
    get_task_invitation_acceptance_service,
    get_task_member_service,
)
from tests.support.browser import Browser
from tests.support.resend import FakeResend

__all__ = [
    "ACCEPTANCES",
    "ACCEPTED",
    "LINK_INVALID",
    "NOTHING_TO_SAY",
    "accept",
    "clock_at",
    "code_hash",
    "outcomes",
    "sent_codes",
]

ACCEPTANCES = "/api/v1/task-invitation-acceptances"
"""The path of ``createTaskInvitationAcceptance``."""

ACCEPTED = {"accepted": True, "linkInvalid": False}
LINK_INVALID = {"accepted": False, "linkInvalid": True}
NOTHING_TO_SAY = {"accepted": False, "linkInvalid": False}


def code_hash(code: str) -> str:
    """Return how the platform stores the link code ``code``."""
    return hashlib.sha256(code.encode()).hexdigest()


def sent_codes(resend: FakeResend) -> list[str]:
    """Return the link code of every invitation mail the stand-in took, in order."""
    found = [
        re.search(r"taskInvitation=([A-Za-z0-9_-]+)", mail.body["text"]) for mail in resend.requests
    ]
    return [match.group(1) for match in found if match is not None]


async def accept(browser: Browser, code: str) -> httpx.Response:
    """Send the caller's acceptance of ``code``; it must answer ``200``."""
    response = await browser.request("POST", ACCEPTANCES, csrf=True, json={"token": code})
    assert response.status_code == 200, response.text
    return response


async def outcomes(db: AsyncSession) -> dict[str, str]:
    """Return what became of every link that no longer works, by the hash of its code."""
    await db.rollback()
    rows = await db.execute(
        select(TaskMemberInvitationTrace.token_hash, TaskMemberInvitationTrace.outcome)
    )
    return {token_hash: outcome for token_hash, outcome in rows.tuples()}


@contextmanager
def clock_at(app: FastAPI, moment: datetime | Clock) -> Iterator[list[datetime]]:
    """Serve reading the members and accepting an invitation as if it were ``moment``.

    Args:
        app: The app to serve.
        moment: The time, or a clock when it moves on during the test.

    Yields:
        The readings of the clock so far, to count them.
    """
    readings: list[datetime] = []

    def clock() -> datetime:
        now = moment if isinstance(moment, datetime) else moment()
        readings.append(now)
        return now

    def members(
        request: Request, db: Annotated[AsyncSession, Depends(get_db)]
    ) -> TaskMemberService:
        settings = request.app.state.settings
        return TaskMemberService(db, mail_configured=settings.mail_configured(), clock=clock)

    def acceptance(
        db: Annotated[AsyncSession, Depends(get_db)],
    ) -> TaskInvitationAcceptanceService:
        return TaskInvitationAcceptanceService(db, clock=clock)

    services: dict[Callable[..., Any], Callable[..., Any]] = {
        get_task_member_service: members,
        get_task_invitation_acceptance_service: acceptance,
    }
    # nosemgrep: label-suite-test-dependency-overrides -- T4 the clock only, invitation-expiry D2
    app.dependency_overrides.update(services)
    try:
        yield readings
    finally:
        for service in services:
            # nosemgrep: label-suite-test-dependency-overrides -- T4 back to the real clock
            app.dependency_overrides.pop(service, None)
