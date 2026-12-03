"""The profile form's expected account is checked against the current session."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.avatars import png
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration
PROFILE = "/api/v1/current-profile"
AVATAR = "/api/v1/current-profile-avatar"
HEADER = "X-Expected-Account-Id"
TEXT = {"name": "Edited", "contactInfo": "Updated contact"}
TEXT_PARTS = [(key, (None, value)) for key, value in TEXT.items()]
REMOVE = [*TEXT_PARTS, ("avatarAction", (None, "remove"))]
REPLACE = [
    *TEXT_PARTS,
    ("avatarAction", (None, "replace")),
    ("avatar", ("replacement.png", png(4))),
]


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", PROFILE, {}),
        ("PATCH", PROFILE, {"json": TEXT}),
        ("PUT", AVATAR, {"files": REMOVE}),
        ("PUT", AVATAR, {"files": REPLACE}),
    ],
    ids=["read", "edit-text", "remove-image", "replace-image"],
)
async def test_previous_forms_owner_is_refused_before_profile_access(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    method: str,
    path: str,
    body: dict[str, Any],
) -> None:
    _, previous = await signed_in(client, account_db)
    browser, current = await signed_in(client, account_db, email="current@example.org")
    image = png(3)
    upload = await browser.request(
        "PUT",
        AVATAR,
        csrf=True,
        files=[
            ("name", (None, "Current")),
            ("contactInfo", (None, "Current contact")),
            ("avatarAction", (None, "replace")),
            ("avatar", ("current.png", image)),
        ],
        headers={HEADER: str(current.id)},
    )
    assert upload.status_code == 200
    before = upload.json()["data"]

    rejected = await browser.request(
        method, path, csrf=True, headers={HEADER: str(previous.id)}, **body
    )

    assert_error(rejected, 403, "PERMISSION_DENIED")
    assert str(previous.id) not in rejected.text and str(current.id) not in rejected.text
    assert (await browser.request("GET", PROFILE)).json()["data"] == before
    assert (await browser.request("GET", before["avatarUrl"])).content == image


async def test_mismatched_owner_is_refused_before_consuming_the_multipart_body(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, previous = await signed_in(client, account_db)
    browser, _ = await signed_in(client, account_db, email="current@example.org")
    consumed = False

    async def body() -> AsyncIterator[bytes]:
        nonlocal consumed
        consumed = True
        yield b"--avatar--\r\n"

    response = await browser.request(
        "PUT",
        AVATAR,
        csrf=True,
        headers={HEADER: str(previous.id), "Content-Type": "multipart/form-data; boundary=avatar"},
        content=body(),
    )
    assert_error(response, 403, "PERMISSION_DENIED")
    assert not consumed


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [("GET", PROFILE, {}), ("PATCH", PROFILE, {"json": TEXT}), ("PUT", AVATAR, {"files": REMOVE})],
)
async def test_header_requires_a_session_and_a_valid_matching_uuid(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    method: str,
    path: str,
    body: dict[str, Any],
) -> None:
    browser, owner = await signed_in(client, account_db)
    assert_error(
        await client.request(method, path, headers={HEADER: str(owner.id)}, **body),
        401,
        "AUTH_REQUIRED",
    )
    invalid = await browser.request(method, path, csrf=True, headers={HEADER: "invalid-id"}, **body)
    error = assert_error(invalid, 422, "VALIDATION_FAILED")["errors"][0]
    assert (error["location"], error["field"]) == ("header", HEADER)
    assert "invalid-id" not in invalid.text
    matched = await browser.request(
        method, path, csrf=True, headers={HEADER: str(owner.id)}, **body
    )
    assert matched.status_code == 200
    legacy_profile = await browser.request("GET", PROFILE)
    assert legacy_profile.json()["data"] == matched.json()["data"]
    if method == "GET":
        assert matched.headers.get("Cache-Control") == "private, no-store"
        assert legacy_profile.headers.get("Cache-Control") == "private, no-store"
    else:
        assert matched.json()["data"]["name"] == TEXT["name"]
        assert matched.json()["data"]["contactInfo"] == TEXT["contactInfo"]


async def test_permission_check_precedes_expected_account_validation(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.view")
    denied = await browser.request("GET", PROFILE, headers={HEADER: "invalid-id"})
    assert_error(denied, 403, "PERMISSION_DENIED")
