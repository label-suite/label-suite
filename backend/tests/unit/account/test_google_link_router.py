"""Router unit test for ``POST /api/v1/google-links`` failures (design P-D4, system-design D12).

No HTTP request can place a second write between the service's read and its update
without replacing an object of the app, so the write conflict is raised here by a
``GoogleLinkService`` subclass handed in through the production app's dependency
overrides, the pattern of ``test_password_reset_router.py``. The router must catch the
conflict in the same branch as the link failure: both answer with only the flow cookie
cleared and the login cookies left alone.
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
from app.modules.account.router.profile import REQUIRE_EDIT, REQUIRE_VIEW
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleLinkFailedError,
    GoogleLinkService,
    get_google_link_service,
)
from tests.conftest import make_test_settings
from tests.support.browser import cleared

PATH = "/api/v1/google-links"
PRINCIPAL = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user")


class RefusingLinks:
    """Stands in for ``GoogleLinkService``: its ``complete`` raises the given error."""

    def __init__(self, error: type[Exception]) -> None:
        self._error = error

    async def complete(
        self,
        principal: Principal,
        code: str,
        state: str,
        flow_cookie: str | None,
        now: datetime,
    ) -> None:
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
    def build(error: type[Exception]) -> AsyncIterator[httpx.AsyncClient]:
        app = create_app(make_test_settings(tmp_path))
        app.dependency_overrides[REQUIRE_VIEW] = _grant
        app.dependency_overrides[REQUIRE_EDIT] = _grant
        app.dependency_overrides[get_google_link_service] = lambda: cast(
            GoogleLinkService, RefusingLinks(error)
        )
        transport = httpx.ASGITransport(app=app)
        return cast(
            AsyncIterator[httpx.AsyncClient],
            httpx.AsyncClient(transport=transport, base_url="http://testserver"),
        )

    return build


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (AccountUpdateConflictError, 409, "ACCOUNT_UPDATE_CONFLICT"),
        (GoogleLinkFailedError, 400, "ACCOUNT_GOOGLE_LINK_FAILED"),
    ],
)
async def test_01_04_s104_a_conflict_and_a_failure_both_clear_only_the_flow_cookie(
    make_client: Any, error: type[Exception], status: int, code: str
) -> None:
    """[01-04-S104] A 409 on finishing a link clears the flow cookie, like a 400."""
    async with make_client(error) as http:
        response = await http.post(
            PATH,
            json={"code": "4/c", "state": "link.s"},
            headers={"Cookie": f"{OIDC_FLOW_COOKIE}=flow"},
        )

    body = response.json()
    assert (response.status_code, body["code"]) == (status, code)
    assert body["data"] is None
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert not {ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE} & cleared(response)
