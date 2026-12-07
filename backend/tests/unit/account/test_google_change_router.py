"""Router unit test for ``POST /api/v1/google-link-changes`` refusals (system-design D2, D5).

A write conflict needs a second write between the service's read and its lock, which no
HTTP request can place without replacing an object of the app, so every refusal is
raised here by a ``GoogleAccountChangeService`` subclass handed in through the
production app's dependency overrides, the pattern of ``test_google_link_router.py``. All
three refusals answer with only the flow cookie cleared and the sign-in cookies left.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from pathlib import Path
from typing import Any, cast

import httpx
import pytest

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.cookies import ACCESS_COOKIE, CSRF_COOKIE, OIDC_FLOW_COOKIE, REFRESH_COOKIE
from app.core.permissions import PermissionKey
from app.main import create_app
from app.modules.account.router.profile import REQUIRE_EDIT
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleAccountChangeService,
    GoogleAccountUnchangedError,
    GoogleChangeFailedError,
    GoogleChangeNotice,
    get_google_account_change_service,
)
from tests.conftest import make_test_settings
from tests.support.browser import cleared

PATH = "/api/v1/google-link-changes"
PRINCIPAL = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user")


class RefusingChanges(GoogleAccountChangeService):
    """A ``GoogleAccountChangeService`` whose ``complete`` raises the given error."""

    def __init__(self, error: type[Exception]) -> None:
        self._error = error

    async def complete(
        self,
        principal: Principal,
        code: str,
        state: str,
        flow_cookie: str | None,
        now: datetime,
    ) -> GoogleChangeNotice:
        """Raise the chosen error, as a real completion would."""
        raise self._error


def _grant() -> AccessGrant:
    return AccessGrant(
        principal=PRINCIPAL,
        key=PermissionKey.ACCOUNT_PROFILE_EDIT,
        task_id=None,
        task_roles=frozenset(),
        effective_roles=frozenset({"user"}),
        acting_role=None,
        matrix_version=1,
    )


@pytest.fixture
def make_client(tmp_path: Path) -> Any:
    def build(service: GoogleAccountChangeService) -> AsyncIterator[httpx.AsyncClient]:
        app = create_app(make_test_settings(tmp_path))
        app.dependency_overrides[REQUIRE_EDIT] = _grant
        app.dependency_overrides[get_google_account_change_service] = lambda: service
        transport = httpx.ASGITransport(app=app)
        return cast(
            AsyncIterator[httpx.AsyncClient],
            httpx.AsyncClient(transport=transport, base_url="http://testserver"),
        )

    return build


async def _finish(http: httpx.AsyncClient) -> httpx.Response:
    return await http.post(
        PATH,
        json={"code": "4/c", "state": "change.s"},
        headers={"Cookie": f"{OIDC_FLOW_COOKIE}=flow"},
    )


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (GoogleChangeFailedError, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED"),
        (GoogleAccountUnchangedError, 409, "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED"),
        (AccountUpdateConflictError, 409, "ACCOUNT_UPDATE_CONFLICT"),
    ],
)
async def test_each_refusal_clears_only_the_flow_cookie(
    make_client: Any, error: type[Exception], status: int, code: str
) -> None:
    async with make_client(RefusingChanges(error)) as http:
        response = await _finish(http)

    body = response.json()
    assert (response.status_code, body["code"]) == (status, code)
    assert body["data"] is None
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert not {ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE} & cleared(response)
