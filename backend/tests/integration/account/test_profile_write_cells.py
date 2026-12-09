"""Integration tests: the nine profile-settings writes need both cells open.

Every write of the profile page, the password, the Email change, the Google link and the
Google change authorizes with ``account.profile.view`` and ``account.profile.edit``; the
notification-preference save needs only the view cell (see ``test_notification_preferences``).
A closed cell of either kind answers the same ``403 PERMISSION_DENIED`` and changes nothing:
no name, avatar, password, pending Email change or linked Google account, no mail and no
Google flow cookie. The real app, real authentication and the real matrix (``matrix_db``).
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from app.modules.account.models import User
from tests.factories.accounts import PLAIN, reload_user
from tests.support.browser import Browser, set_cookies
from tests.support.email_change import change_rows
from tests.support.google_link import (
    CHANGE_AUTHORIZATIONS,
    CHANGES,
    LINK_AUTHORIZATIONS,
    LINKS,
    OLD_SUB,
    change,
    link,
    linked,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

PROFILE = "/api/v1/current-profile"
AVATAR = "/api/v1/current-profile-avatar"
CREDENTIAL_PATH = "/api/v1/current-password"
CHANGES_PATH = "/api/v1/email-changes"
RESENDS_PATH = "/api/v1/email-change-resends"
NEW_CREDENTIAL = "NewPass456"


@dataclass
class Setup:
    """Two signed-in platform members and the flows started before a cell was closed."""

    plain: Browser
    linked: Browser
    link_state: str
    change_state: str


Write = Callable[[Setup], Awaitable[httpx.Response]]


async def _patch(s: Setup) -> httpx.Response:
    body = {"name": "改過的名字", "contactInfo": "x"}
    return await s.plain.request("PATCH", PROFILE, json=body, csrf=True)


async def _avatar(s: Setup) -> httpx.Response:
    form = [
        ("name", (None, "改過的名字")),
        ("contactInfo", (None, "")),
        ("avatarAction", (None, "remove")),
    ]
    return await s.plain.request("PUT", AVATAR, files=form, csrf=True)


async def _password(s: Setup) -> httpx.Response:
    body = {"currentPassword": PLAIN, "newPassword": NEW_CREDENTIAL}
    return await s.plain.request("PUT", CREDENTIAL_PATH, json=body, csrf=True)


async def _email_change(s: Setup) -> httpx.Response:
    body = {"newEmail": "new@example.com", "currentPassword": PLAIN}
    return await s.plain.request("POST", CHANGES_PATH, json=body, csrf=True)


async def _email_resend(s: Setup) -> httpx.Response:
    return await s.plain.request("POST", RESENDS_PATH, json={}, csrf=True)


async def _link_start(s: Setup) -> httpx.Response:
    body = {"currentPassword": PLAIN}
    return await s.plain.request("POST", LINK_AUTHORIZATIONS, json=body, csrf=True)


async def _link_finish(s: Setup) -> httpx.Response:
    body = {"code": "4/test-code", "state": s.link_state}
    return await s.plain.request("POST", LINKS, json=body, csrf=True)


async def _change_start(s: Setup) -> httpx.Response:
    body = {"currentPassword": PLAIN}
    return await s.linked.request("POST", CHANGE_AUTHORIZATIONS, json=body, csrf=True)


async def _change_finish(s: Setup) -> httpx.Response:
    body = {"code": "4/test-code", "state": s.change_state}
    return await s.linked.request("POST", CHANGES, json=body, csrf=True)


WRITES: dict[str, Write] = {
    "updateCurrentProfile": _patch,
    "updateCurrentProfileAvatar": _avatar,
    "updateCurrentPassword": _password,
    "createEmailChange": _email_change,
    "createEmailChangeResend": _email_resend,
    "createGoogleLinkAuthorization": _link_start,
    "createGoogleLink": _link_finish,
    "createGoogleLinkChangeAuthorization": _change_start,
    "createGoogleLinkChange": _change_finish,
}


async def _prepare(client: httpx.AsyncClient, db: AsyncSession, google: FakeGoogle) -> Setup:
    plain, _ = await signed_in(client, db, email="plain@example.com")
    _, link_state = await link(plain, google)
    on_google, _ = await linked(client, db, email="linked@example.com")
    _, change_state = await change(on_google, google)
    return Setup(plain, on_google, link_state, change_state)


async def _assert_nothing_changed(
    db: AsyncSession, publish: PublishSpy, google: FakeGoogle
) -> None:
    plain = await _user(db, "plain@example.com")
    linked_user = await _user(db, "linked@example.com")
    assert (plain.name, plain.contact_info, plain.avatar_url) == ("王小明", "", None)
    assert plain.google_subject is None
    assert linked_user.google_subject == OLD_SUB
    assert await change_rows(db) == []
    assert publish.calls == []
    assert google.exchanges == []


async def _user(db: AsyncSession, email: str) -> User:
    found = (await db.execute(select(User).where(User.email == email))).scalar_one()
    return await reload_user(db, found.id)


@pytest.mark.parametrize("closed", ["account.profile.edit", "account.profile.view"])
async def test_a_closed_cell_of_either_kind_refuses_all_nine_writes_alike(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    google: FakeGoogle,
    publish: PublishSpy,
    closed: str,
) -> None:
    """Each of the nine writes answers the same 403 and leaves everything as it was."""
    setup = await _prepare(google_mail_client, audit_db, google)
    password_before = (await _user(audit_db, "plain@example.com")).hashed_password
    await turn_off(matrix_db, "user", closed)

    refusals: dict[str, httpx.Response] = {}
    for operation, write in WRITES.items():
        refusals[operation] = await write(setup)

    answers = set()
    for operation, response in refusals.items():
        body = assert_error(response, 403, "PERMISSION_DENIED")
        assert OIDC_FLOW_COOKIE not in set_cookies(response), operation
        answers.add((body["message"], response.headers["Content-Language"]))
    assert len(answers) == 1
    await _assert_nothing_changed(audit_db, publish, google)
    assert (await _user(audit_db, "plain@example.com")).hashed_password == password_before


async def test_01_04_s186_a_new_name_is_refused_when_the_edit_cell_is_off(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    google: FakeGoogle,
) -> None:
    """[01-04-S186] Saving a new name with the edit cell off is 403 and the name stays."""
    setup = await _prepare(google_mail_client, audit_db, google)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await _patch(setup)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert (await _user(audit_db, "plain@example.com")).name == "王小明"


@pytest.mark.parametrize("path", [CHANGES_PATH, RESENDS_PATH])
async def test_a_closed_view_cell_is_refused_before_the_missing_mail_service(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    path: str,
) -> None:
    """Authorization comes before the mail-service condition: 403, not 409 unavailable."""
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.view")
    body = {"newEmail": "new@example.com", "currentPassword": PLAIN} if path == CHANGES_PATH else {}

    response = await browser.request("POST", path, json=body, csrf=True)

    assert_error(response, 403, "PERMISSION_DENIED")
