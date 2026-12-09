"""The pending Email change in the caller's profile (spec ``account-profile``, D11, D12).

``getCurrentProfile`` and ``updateCurrentProfile`` answer the account's own pending
change while it has not expired, as the new Email and the seconds until a resend, and
whether this deployment can change the Email at all. ``registration_client`` serves an
app with a mail service, the shared ``client`` one without. A pending change is written
to its table as test set-up, mailed some seconds back, so nothing sleeps; the countdown
at given instants is read from ``ProfileService`` built directly with an explicit ``now``.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_storage import UploadStorage
from app.modules.account.service import EmailChangePolicy, ProfileService
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of
from tests.support.profile import PROFILE_KEYS, signed_in

pytestmark = pytest.mark.integration

PROFILE = "/api/v1/current-profile"
PENDING_KEYS = {"email", "resendAvailableInSeconds"}
LINK_SECRETS = ("tokenHash", "token_hash", "token", "expiresAt", "expires_at", "lastSentAt")
"""Keys of the pending change that stay on the server: its link and its times."""
TASK_KEYS = ("taskId", "answer", "answers", "groundTruth", "isTestSet", "testSet", "goldLabel")
"""Task and answer keys no profile response may carry (Hard Rule 6)."""
NEW = "new@example.com"


async def _profile(browser: Browser) -> dict[str, Any]:
    response = await browser.request("GET", PROFILE)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def _patch(browser: Browser, body: object) -> httpx.Response:
    return await browser.request("PATCH", PROFILE, json=body, csrf=True)


async def test_01_04_s117_another_device_reads_the_pending_change_and_its_countdown(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S117] Mailed 20 seconds ago: another device reads the new Email and 40."""
    _, user = await signed_in(registration_client, account_db, email="ms.chen@gmail.com")
    other_device = Browser(registration_client)
    assert (await other_device.sign_in("ms.chen@gmail.com")).status_code == 201
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(seconds=20))

    data = await _profile(other_device)

    assert set(data) == PROFILE_KEYS
    assert data["pendingEmailChange"] == {"email": NEW, "resendAvailableInSeconds": 40}
    assert data["maskedEmail"] == "ms.***@gmail.com"
    assert data["emailChangeAvailable"] is True


async def test_01_04_s117_the_countdown_follows_the_platform_clock(
    account_db: AsyncSession,
    tmp_path: Path,
) -> None:
    """[01-04-S117] The seconds count down with ``now`` and stop at 0 once cooled."""
    user = await add_user(account_db)
    sent = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
    await add_pending(account_db, user.id, NEW, sent_at=sent)
    service = ProfileService(
        account_db,
        policy=EmailChangePolicy(),
        email_change_available=True,
        storage=UploadStorage(tmp_path),
    )

    seconds = []
    for elapsed in (0, 20, 45, 59.5, 60, 61):
        data = await service.get(user.id, sent + timedelta(seconds=elapsed), can_edit=True)
        assert data.pending_email_change is not None
        seconds.append(data.pending_email_change.resend_available_in_seconds)

    assert seconds == [60, 40, 15, 1, 0, 0]


async def test_01_04_s119_an_expired_pending_change_reads_null(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S119] Past its 30 minutes the pending change is gone from the profile."""
    browser, user = await signed_in(registration_client, account_db)
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(minutes=31))

    data = await _profile(browser)

    assert data["pendingEmailChange"] is None
    assert await pending_of(account_db, user.id) is not None


async def test_01_04_s119_the_pending_change_ends_exactly_at_its_expiry(
    account_db: AsyncSession,
    tmp_path: Path,
) -> None:
    """[01-04-S119] Shown up to the last instant before ``expires_at``, null from it on."""
    user = await add_user(account_db)
    sent = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
    await add_pending(account_db, user.id, NEW, sent_at=sent)
    service = ProfileService(
        account_db,
        policy=EmailChangePolicy(),
        email_change_available=True,
        storage=UploadStorage(tmp_path),
    )
    expiry = sent + timedelta(minutes=30)

    before = await service.get(user.id, expiry - timedelta(microseconds=1), can_edit=True)
    at = await service.get(user.id, expiry, can_edit=True)

    assert before.pending_email_change is not None
    assert before.pending_email_change.email == NEW
    assert at.pending_email_change is None


async def test_01_04_s26_without_a_mail_service_the_change_is_unavailable_but_still_shown(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S26] No mail service: ``emailChangeAvailable`` false, the pending change kept."""
    browser, user = await signed_in(client, account_db)
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(seconds=90))

    data = await _profile(browser)

    assert data["emailChangeAvailable"] is False
    assert data["pendingEmailChange"] == {"email": NEW, "resendAvailableInSeconds": 0}


async def test_saving_the_name_answers_the_same_pending_change(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Spec ``account-profile``: ``PATCH`` answers the nine keys, the pending change as read."""
    browser, user = await signed_in(registration_client, account_db)
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(seconds=90))
    read = await _profile(browser)

    response = await _patch(browser, {"name": "王大明", "contactInfo": ""})

    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == PROFILE_KEYS
    assert data["pendingEmailChange"] == read["pendingEmailChange"]
    assert data["emailChangeAvailable"] is True
    assert data["name"] == "王大明"


async def test_the_pending_change_carries_no_link_secret_and_no_task_field(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Spec ``account-email-change``: no token, hash, expiry, task or answer is answered."""
    browser, user = await signed_in(registration_client, account_db)
    raw = await add_pending(account_db, user.id, NEW)
    row = await pending_of(account_db, user.id)
    assert row is not None

    for response in (
        await browser.request("GET", PROFILE),
        await _patch(browser, {"name": "王大明", "contactInfo": ""}),
    ):
        assert response.status_code == 200
        data = response.json()["data"]
        assert set(data["pendingEmailChange"]) == PENDING_KEYS
        for value in (raw, row.token_hash, row.expires_at.isoformat()):
            assert value not in response.text
        for key in (*LINK_SECRETS, *TASK_KEYS):
            assert f'"{key}"' not in response.text


async def test_an_annotator_reads_no_answer_through_the_profile(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """An annotator's profile, pending change or not, carries no task or answer field."""
    browser, user = await signed_in(registration_client, account_db, role="user")

    first = await browser.request("GET", PROFILE)
    await add_pending(account_db, user.id, NEW)
    second = await browser.request("GET", PROFILE)

    for response in (first, second):
        assert set(response.json()["data"]) == PROFILE_KEYS
        for key in TASK_KEYS:
            assert f'"{key}"' not in response.text
