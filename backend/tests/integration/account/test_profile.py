"""Integration tests for reading and changing the caller's own profile (spec ``account-profile``).

The real app, real authentication and the real permission matrix: ``matrix_db`` switches
a cell off the way an administrator would. Every response is checked for its exact key
set, so a new field cannot slip out unnoticed (security-agent-rules S4). The shared
``client`` serves an app without a mail service and ``registration_client`` one with it,
which is what ``emailChangeAvailable`` reports; the pending Email change itself is
tested in ``test_profile_pending_email_change.py``.
"""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.errors import DatabaseUnavailableError
from app.modules.admin.models import AdminRolePermission
from tests.factories.accounts import add_user, reload_user
from tests.support.browser import Browser
from tests.support.profile import PROFILE_KEYS, assert_error, set_user, signed_in, turn_off

pytestmark = pytest.mark.integration

PROFILE = "/api/v1/current-profile"
HIDDEN_KEYS = (
    "email",
    "hashedPassword",
    "googleSubject",
    "credentialVersion",
    "role",
    "isActive",
    "isSeeder",
    "id",
    "userId",
)
PROFILE_OPERATIONS = (
    "getCurrentProfile",
    "updateCurrentProfile",
    "updateCurrentPassword",
    "getNotificationPreferences",
    "updateNotificationPreferences",
    "createGoogleLinkAuthorization",
    "createGoogleLink",
    "createEmailChange",
    "createEmailChangeResend",
)
"""The nine profile-settings operations."""


async def _profile(browser: Browser) -> dict[str, Any]:
    response = await browser.request("GET", PROFILE)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def _patch(browser: Browser, body: object, *, csrf: bool = True) -> httpx.Response:
    return await browser.request("PATCH", PROFILE, json=body, csrf=csrf)


# --- reading ---------------------------------------------------------------------------


async def test_01_04_s01_the_profile_has_exactly_ten_masked_fields(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S01] The profile answers exactly ten fields, the Email masked."""
    browser, _ = await signed_in(
        registration_client, account_db, email="ms.chen@gmail.com", name="陳小明"
    )

    response = await browser.request("GET", PROFILE, headers={"Accept-Language": "zh-TW"})

    assert response.status_code == 200
    assert response.json()["message"] == "Success"
    assert response.headers["Content-Language"] == "en"
    assert response.json()["data"] == {
        "name": "陳小明",
        "contactInfo": "",
        "maskedEmail": "ms.***@gmail.com",
        "hasPassword": True,
        "googleLinked": False,
        "googleEmail": None,
        "pendingEmailChange": None,
        "emailChangeAvailable": True,
        "avatarUrl": None,
        "canEdit": True,
    }
    assert "ms.chen@gmail.com" not in response.text
    for key in HIDDEN_KEYS:
        assert f'"{key}"' not in response.text


async def test_01_04_s01_an_account_without_a_local_password_reads_has_password_false(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S01] ``hasPassword`` is false for an account with no local password."""
    browser, user = await signed_in(client, account_db)
    await set_user(account_db, user.id, hashed_password=None)

    assert (await _profile(browser))["hasPassword"] is False


async def test_01_04_s64_a_linked_account_reads_its_google_email(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S64] A linked account sees which Google account it is linked to."""
    browser, user = await signed_in(client, account_db, google_subject="google-sub-1")
    await set_user(account_db, user.id, google_email="ming.chen@gmail.com")

    data = await _profile(browser)

    assert (data["googleLinked"], data["googleEmail"]) == (True, "ming.chen@gmail.com")
    assert set(data) == PROFILE_KEYS


async def test_01_04_s72_a_linked_account_without_a_recorded_email_reads_null(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S72] Linked but no Google Email recorded yet: linked, Email null."""
    browser, _ = await signed_in(client, account_db, google_subject="google-sub-1")

    data = await _profile(browser)

    assert (data["googleLinked"], data["googleEmail"]) == (True, None)


async def test_an_unlinked_account_never_shows_a_stale_google_email(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    await set_user(account_db, user.id, google_email="stale@gmail.com")

    data = await _profile(browser)

    assert (data["googleLinked"], data["googleEmail"]) == (False, None)


@pytest.mark.parametrize(
    ("role", "is_seeder"), [("user", False), ("super_admin", False), ("super_admin", True)]
)
async def test_01_04_s01_every_system_role_reads_the_same_shape(
    client: httpx.AsyncClient, account_db: AsyncSession, role: str, is_seeder: bool
) -> None:
    """[01-04-S01] Platform members, system admins and the Seeder admin read the same keys."""
    browser, _ = await signed_in(
        client, account_db, email="admin@example.org", name="管理員", role=role, is_seeder=is_seeder
    )

    data = await _profile(browser)

    assert set(data) == PROFILE_KEYS
    assert (data["name"], data["maskedEmail"]) == ("管理員", "adm***@example.org")


async def test_01_04_s02_reading_without_a_session_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S02] Reading the profile without any cookie answers 401 AUTH_REQUIRED."""
    assert_error(await client.get(PROFILE), 401, "AUTH_REQUIRED")


async def test_reading_with_the_view_cell_off_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.view")

    assert_error(await browser.request("GET", PROFILE), 403, "PERMISSION_DENIED")


async def test_the_edit_cell_off_reads_200_with_can_edit_false(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """The view cell stays on, the edit cell is off: the read works and says it cannot edit."""
    browser, _ = await signed_in(
        registration_client, account_db, email="ms.chen@gmail.com", name="陳小明"
    )
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await browser.request("GET", PROFILE)

    assert response.status_code == 200
    assert response.json()["data"] == {
        "name": "陳小明",
        "contactInfo": "",
        "maskedEmail": "ms.***@gmail.com",
        "hasPassword": True,
        "googleLinked": False,
        "googleEmail": None,
        "pendingEmailChange": None,
        "emailChangeAvailable": True,
        "avatarUrl": None,
        "canEdit": False,
    }
    for text in ("account.profile", "role", "version"):
        assert text not in response.text


async def test_the_admin_edit_cell_off_reports_false_for_both_admins_only(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Turning off the system admin column leaves the platform member able to edit."""
    await turn_off(matrix_db, "super_admin", "account.profile.edit")
    seen: dict[str, bool] = {}
    for label, email, role, is_seeder in (
        ("admin", "admin@example.org", "super_admin", False),
        ("seeder", "seeder@example.org", "super_admin", True),
        ("member", "member@example.org", "user", False),
    ):
        browser, _ = await signed_in(
            client, account_db, email=email, role=role, is_seeder=is_seeder
        )
        response = await browser.request("GET", PROFILE)
        assert response.status_code == 200
        seen[label] = response.json()["data"]["canEdit"]

    assert seen == {"admin": False, "seeder": False, "member": True}


async def test_a_missing_edit_cell_row_reads_can_edit_false_and_refuses_the_save(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """A deleted edit row is a closed cell: the read says so and the save is 403."""
    browser, user = await signed_in(client, account_db, name="王小明")
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "user",
                AdminRolePermission.permission_key == "account.profile.edit",
            )
        )

    read = await browser.request("GET", PROFILE)
    saved = await _patch(browser, {"name": "王大明", "contactInfo": ""})

    assert read.status_code == 200 and read.json()["data"]["canEdit"] is False
    assert_error(saved, 403, "PERMISSION_DENIED")
    assert (await reload_user(account_db, user.id)).name == "王小明"


async def test_a_failed_matrix_read_for_the_edit_cell_fails_the_request_instead_of_reading_false(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The view cell passes, then the edit cell's read fails: a server error, not canEdit false."""
    browser, _ = await signed_in(client, account_db)
    real = app.state.permission_matrix_provider

    class FailsOnEdit:
        async def lookup(self, db: Any, layer: Any, key: Any, role_keys: Any) -> Any:
            if str(key) == "account.profile.edit":
                raise DatabaseUnavailableError
            return await real.lookup(db, layer, key, role_keys)

    app.state.permission_matrix_provider = FailsOnEdit()

    response = await browser.request("GET", PROFILE)

    assert response.status_code == 503
    assert response.json()["data"] is None
    assert "canEdit" not in response.text


async def test_a_successful_save_reports_can_edit_true(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _patch(browser, {"name": "王大明", "contactInfo": ""})

    assert response.status_code == 200
    assert response.json()["data"]["canEdit"] is True


# --- changing --------------------------------------------------------------------------


async def test_01_04_s05_a_new_name_is_stored_and_read_by_the_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S05] A changed name is stored and the current session reads it."""
    browser, user = await signed_in(client, account_db, name="王小明")

    response = await _patch(browser, {"name": "王大明", "contactInfo": ""})

    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == PROFILE_KEYS
    assert data["name"] == "王大明"
    assert (await browser.me()).json()["data"]["user"]["name"] == "王大明"
    assert (await reload_user(account_db, user.id)).name == "王大明"


async def test_01_04_s07_the_contact_info_is_stored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S07] The contact info is stored as sent."""
    browser, user = await signed_in(client, account_db)

    response = await _patch(browser, {"name": "王小明", "contactInfo": "LINE: ming0101"})

    assert response.status_code == 200
    assert response.json()["data"]["contactInfo"] == "LINE: ming0101"
    assert (await reload_user(account_db, user.id)).contact_info == "LINE: ming0101"


async def test_01_04_s08_the_contact_info_may_be_emptied(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S08] An emptied contact info is stored as the empty string."""
    browser, user = await signed_in(client, account_db)
    await set_user(account_db, user.id, contact_info="LINE: ming0101")

    response = await _patch(browser, {"name": "王小明", "contactInfo": ""})

    assert response.status_code == 200
    assert response.json()["data"]["contactInfo"] == ""
    assert (await reload_user(account_db, user.id)).contact_info == ""


async def test_the_name_is_trimmed_and_the_contact_info_is_kept_as_typed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)

    response = await _patch(browser, {"name": "  王大明  ", "contactInfo": "  手機 0912  "})

    assert response.status_code == 200
    data = response.json()["data"]
    assert (data["name"], data["contactInfo"]) == ("王大明", "  手機 0912  ")
    stored = await reload_user(account_db, user.id)
    assert (stored.name, stored.contact_info) == ("王大明", "  手機 0912  ")


async def test_the_longest_name_and_contact_info_are_accepted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _patch(browser, {"name": "名" * 100, "contactInfo": "聯" * 255})

    assert response.status_code == 200
    assert response.json()["data"]["contactInfo"] == "聯" * 255


@pytest.mark.parametrize(
    ("label", "body", "field"),
    [
        ("[01-04-S06] blank name", {"name": "   ", "contactInfo": ""}, "name"),
        ("[01-04-S60] 101-character name", {"name": "名" * 101, "contactInfo": ""}, "name"),
        (
            "[01-04-S10] 256-character contact",
            {"name": "王", "contactInfo": "聯" * 256},
            "contactInfo",
        ),
        ("missing contact info", {"name": "王"}, "contactInfo"),
        ("missing name", {"contactInfo": ""}, "name"),
        ("null contact info", {"name": "王", "contactInfo": None}, "contactInfo"),
    ],
)
async def test_01_04_s06_s10_s60_invalid_profiles_are_refused_and_nothing_is_written(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    label: str,
    body: dict[str, Any],
    field: str,
) -> None:
    """[01-04-S06][01-04-S10][01-04-S60] Each invalid body is 422 and changes nothing."""
    browser, user = await signed_in(client, account_db, name="王小明")
    await set_user(account_db, user.id, contact_info="原本的")

    response = await _patch(browser, body)

    payload = assert_error(response, 422, "VALIDATION_FAILED")
    fields = {error["field"] for error in payload["errors"]}
    assert fields == {field}, label
    stored = await reload_user(account_db, user.id)
    assert (stored.name, stored.contact_info) == ("王小明", "原本的")


async def test_01_04_s04_role_status_and_email_fields_are_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S04] A change carrying role, status or Email is 422 and changes nothing."""
    browser, user = await signed_in(client, account_db, name="王小明")
    before = (await browser.me()).json()["data"]["user"]

    response = await _patch(
        browser,
        {
            "name": "新名字",
            "contactInfo": "",
            "role": "super_admin",
            "isActive": False,
            "email": "other@example.com",
        },
    )

    payload = assert_error(response, 422, "VALIDATION_FAILED")
    assert {e["code"] for e in payload["errors"]} == {"extra_forbidden"}
    assert (await browser.me()).json()["data"]["user"] == before
    stored = await reload_user(account_db, user.id)
    assert (stored.name, stored.role, stored.is_active) == ("王小明", "user", True)


async def test_01_04_s04_a_change_only_touches_the_callers_account(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S04] Changing one's profile leaves every other account alone."""
    other = await add_user(account_db, email="other@example.com", name="別人")
    browser, _ = await signed_in(client, account_db)

    assert (await _patch(browser, {"name": "改過", "contactInfo": "x"})).status_code == 200

    unchanged = await reload_user(account_db, other.id)
    assert (unchanged.name, unchanged.contact_info) == ("別人", "")


async def test_changing_without_a_session_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await client.patch(PROFILE, json={"name": "王", "contactInfo": ""})

    assert_error(response, 401, "AUTH_REQUIRED")


async def test_changing_without_the_csrf_header_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db, name="王小明")

    response = await _patch(browser, {"name": "王大明", "contactInfo": ""}, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert (await reload_user(account_db, user.id)).name == "王小明"


async def test_changing_with_the_edit_cell_off_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, user = await signed_in(client, account_db, name="王小明")
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await _patch(browser, {"name": "王大明", "contactInfo": ""})

    assert_error(response, 403, "PERMISSION_DENIED")
    assert (await reload_user(account_db, user.id)).name == "王小明"
    assert (await browser.request("GET", PROFILE)).status_code == 200


# --- the contract ----------------------------------------------------------------------


async def test_01_04_s04_profile_operations_take_no_path_or_query_parameter(
    client: httpx.AsyncClient,
) -> None:
    """[01-04-S04] The session chooses the account for every operation."""
    document = (await client.get("/openapi.json")).json()
    operations = {
        operation["operationId"]: operation
        for path in document["paths"].values()
        for operation in path.values()
        if isinstance(operation, dict) and "operationId" in operation
    }

    for operation_id in PROFILE_OPERATIONS:
        operation = operations[operation_id]
        expected = (
            [("header", "X-Expected-Account-Id")]
            if operation_id in {"getCurrentProfile", "updateCurrentProfile"}
            else []
        )
        assert [(p["in"], p["name"]) for p in operation.get("parameters", [])] == expected
        assert operation["tags"] == ["account"]
    schemas = document["components"]["schemas"]
    names = (
        "ProfileUpdateRequest",
        "ProfileData",
        "PasswordUpdateRequest",
        "NotificationPreferencesUpdateRequest",
        "NotificationPreferencesData",
        "NotificationPreferenceItem",
        "GoogleLinkAuthorizationRequest",
        "GoogleLinkRequest",
        "EmailChangeRequest",
        "EmailChangeResendRequest",
        "PendingEmailChangeData",
    )
    for name in names:
        properties = set(schemas[name]["properties"])
        assert not properties & {"id", "userId", "sessionId", "accountId"}, name
