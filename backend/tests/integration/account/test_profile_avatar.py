"""Authenticated multipart profile writes and private file responses over real ASGI."""

import asyncio
import os
import sqlite3
from collections.abc import AsyncIterator
from tempfile import SpooledTemporaryFile
from typing import Any, BinaryIO

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from starlette import formparsers
from starlette.requests import ClientDisconnect
from starlette.types import Message

from app.core.cookies import CSRF_COOKIE
from app.core.csrf import CSRF_HEADER
from app.modules.account.service.avatar import avatar_url
from tests.factories.accounts import reload_user
from tests.support.avatars import JPEG, WEBP, png
from tests.support.browser import Browser
from tests.support.profile import PROFILE_KEYS, assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration
AVATAR = "/api/v1/current-profile-avatar"
PROFILE = "/api/v1/current-profile"
FILE_LIMIT = 5 * 1024 * 1024
REQUEST_LIMIT = 6 * 1024 * 1024
FORM = [("name", (None, " New ")), ("contactInfo", (None, "")), ("avatarAction", (None, "replace"))]
REMOVE = [*FORM[:2], ("avatarAction", (None, "remove"))]


async def assert_legacy_patch_and_sessions(browser: Browser, url: str) -> None:
    legacy = await browser.request(
        "PATCH", PROFILE, csrf=True, json={"name": "Text", "contactInfo": "phone"}
    )
    assert legacy.status_code == 200 and legacy.json()["data"]["avatarUrl"] == url
    assert set(legacy.json()["data"]) == PROFILE_KEYS
    assert (await browser.me()).json()["data"]["user"]["avatarUrl"] == url
    assert (await browser.refresh()).json()["data"]["user"]["avatarUrl"] == url
    assert (await browser.sign_in()).json()["data"]["user"]["avatarUrl"] == url


@pytest.mark.parametrize(
    ("name", "image", "media", "role"),
    [
        ("a.JPG", JPEG, "image/jpeg", "user"),
        ("a.png", png(size=FILE_LIMIT), "image/png", "super_admin"),
        ("a.webp", WEBP, "image/webp", "user"),
    ],
)
async def test_valid_multipart_returns_exact_private_bytes_until_replaced_or_removed(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    name: str,
    image: bytes,
    media: str,
    role: str,
) -> None:
    browser, user = await signed_in(client, account_db, role=role)
    other, _ = await signed_in(client, account_db, email="other@example.org")

    async def save(content: bytes) -> str:
        response = await browser.request(
            "PUT",
            AVATAR,
            csrf=True,
            files=[*FORM, ("avatar", (name, content, "application/octet-stream"))],
            headers={"Accept-Language": "zh-TW"},
        )
        assert response.status_code == 200, response.text
        assert (response.json()["message"], response.headers["Content-Language"]) == (
            "Success",
            "en",
        )
        data = response.json()["data"]
        assert (data["name"], data["contactInfo"]) == ("New", "")
        url = avatar_url(user.id, (await reload_user(account_db, user.id)).avatar_url)
        assert url and url == data["avatarUrl"]
        assert set(data) == PROFILE_KEYS
        assert data["canEdit"] is True
        return url

    url = await save(image)
    await assert_legacy_patch_and_sessions(browser, url)
    result = await browser.request("GET", url)
    assert result.status_code == 200
    assert result.content == image
    assert result.headers["content-type"] == media
    assert result.headers["cache-control"] == "private, no-store"
    assert result.headers["x-content-type-options"] == "nosniff"
    assert_error(await other.request("GET", url), 404, "NOT_FOUND")
    replacement = await save(image)
    assert replacement != url
    assert_error(await browser.request("GET", url), 404, "NOT_FOUND")
    assert (await browser.request("PUT", AVATAR, csrf=True, files=REMOVE)).status_code == 200
    assert_error(await browser.request("GET", replacement), 404, "NOT_FOUND")
    assert (await browser.me()).json()["data"]["user"]["avatarUrl"] is None


@pytest.mark.parametrize(
    ("parts", "field"),
    [
        (FORM, "avatar"),
        (REMOVE + [("avatar", ("a.png", png()))], "avatar"),
        (FORM + [("avatar", (None, "text"))], "avatar"),
        (REMOVE[:2], "avatarAction"),
        ([(k, v) for k, v in REMOVE if k != "contactInfo"], "contactInfo"),
        ([("name", (None, " ")), *REMOVE[1:]], "name"),
        ([("name", (None, "a" * 101)), *REMOVE[1:]], "name"),
        ([REMOVE[0], ("contactInfo", (None, "a" * 256)), REMOVE[2]], "contactInfo"),
        (FORM + [("avatar", ("a.png", b""))], "avatar"),
        (FORM + [("avatar", ("../a.png", png()))], "avatar"),
        (FORM + [("avatar", (r"C:\photos\a.png", png()))], "avatar"),
        (FORM + [("avatar", ("a.png", png(size=FILE_LIMIT + 1)))], "avatar"),
        (REMOVE + [("name", (None, "duplicate"))], None),
        (REMOVE + [("targetId", (None, "another"))], None),
        (FORM + [("avatar", ("a.png", png())), ("avatar", ("a.png", png()))], None),
    ],
)
async def test_invalid_form_leaves_profile_intact(
    client: httpx.AsyncClient, account_db: AsyncSession, parts: list, field: str | None
) -> None:
    browser, user = await signed_in(client, account_db, name="Original")
    response = await browser.request("PUT", AVATAR, files=parts, csrf=True)
    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert body["errors"]
    if field:
        assert any(e["field"] == field and e["location"] == "body" for e in body["errors"])
    stored = await reload_user(account_db, user.id)
    assert (stored.name, stored.contact_info, stored.avatar_url) == ("Original", "", None)


async def test_rejects_json_and_incomplete_multipart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)
    assert_error(await browser.request("PUT", AVATAR, csrf=True, json={}), 422, "VALIDATION_FAILED")
    body = httpx.Request("PUT", "http://test", files=REMOVE)
    truncated = body.read().rsplit(b"--", 2)[0]
    assert_error(
        await browser.request(
            "PUT",
            AVATAR,
            csrf=True,
            content=truncated,
            headers={"Content-Type": body.headers["Content-Type"]},
        ),
        422,
        "VALIDATION_FAILED",
    )


@pytest.mark.parametrize("extra", [0, 1])
async def test_request_boundary_counts_multipart_overhead(
    client: httpx.AsyncClient, account_db: AsyncSession, extra: int
) -> None:
    browser, _ = await signed_in(client, account_db)
    encoded = httpx.Request(
        "PUT", "http://test", files=FORM + [("avatar", ("a.png", png(size=FILE_LIMIT)))]
    )
    original = encoded.read()
    # A MIME epilogue is outside the file but still part of the bounded request body.
    payload = original + bytes(REQUEST_LIMIT + extra - len(original))
    response = await browser.request(
        "PUT",
        AVATAR,
        csrf=True,
        content=payload,
        headers={
            "Content-Type": encoded.headers["Content-Type"],
            "Content-Length": str(REQUEST_LIMIT),
        },
    )
    if extra:
        assert_error(response, 413, "ACCOUNT_AVATAR_REQUEST_TOO_LARGE")
    else:
        assert response.status_code == 200
        image = await browser.request("GET", response.json()["data"]["avatarUrl"])
        assert image.content == png(size=FILE_LIMIT)


@pytest.mark.parametrize("declared", [True, False])
async def test_counts_actual_request_bytes_and_closes_parser_files(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    declared: bool,
) -> None:
    browser, _ = await signed_in(client, account_db)
    files = []

    def temp(**kwargs: Any):
        f = SpooledTemporaryFile(**kwargs)
        files.append(f)
        return f

    monkeypatch.setattr(formparsers, "SpooledTemporaryFile", temp)

    async def payload() -> AsyncIterator[bytes]:
        yield b'--test\r\nContent-Disposition: form-data; name="avatar"; filename="a.png"\r\n\r\n'
        for _ in range(97):
            yield bytes(65536)

    headers = {"Content-Type": "multipart/form-data; boundary=test", "Accept-Language": "zh-TW"}
    if declared:
        headers["Content-Length"] = str(REQUEST_LIMIT + 1)
    response = await browser.request("PUT", AVATAR, headers=headers, csrf=True, content=payload())
    assert_error(response, 413, "ACCOUNT_AVATAR_REQUEST_TOO_LARGE")
    assert response.headers["Content-Language"] == "zh-TW"
    assert len(files) == (0 if declared else 1)
    assert all(f.closed for f in files)


async def test_requires_real_session_and_current_matrix_cells(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    for method in ["GET", "PUT"]:
        assert_error(await client.request(method, AVATAR), 401, "AUTH_REQUIRED")
    browser, _ = await signed_in(client, account_db)
    for query in ["", "?v=bad", "?v=" + "A" * 64]:
        body = assert_error(await browser.request("GET", AVATAR + query), 422, "VALIDATION_FAILED")
        assert (body["errors"][0]["location"], body["errors"][0]["field"]) == ("query", "v")
    assert_error(await browser.request("GET", AVATAR + "?v=" + "0" * 64), 404, "NOT_FOUND")
    await turn_off(matrix_db, "user", "account.profile.edit")
    assert_error(
        await browser.request("PUT", AVATAR, files=REMOVE, csrf=True), 403, "PERMISSION_DENIED"
    )
    await turn_off(matrix_db, "user", "account.profile.view")
    assert_error(await browser.request("GET", AVATAR + "?v=" + "0" * 64), 403, "PERMISSION_DENIED")


async def test_previous_sessions_csrf_cannot_edit_current_browsers_profile_or_image(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    a, _ = await signed_in(client, account_db)
    b, user = await signed_in(client, account_db, email="b@example.org")
    response = await b.request(
        "PUT", AVATAR, csrf=True, files=FORM + [("avatar", ("b.png", png(12)))]
    )
    assert response.status_code == 200
    url = avatar_url(user.id, (await reload_user(account_db, user.id)).avatar_url)
    assert url
    profile = (await b.request("GET", PROFILE)).json()["data"]
    headers = {CSRF_HEADER: a.cookies[CSRF_COOKIE]}
    assert_error(
        await b.request("PATCH", PROFILE, headers=headers, json={"name": "A", "contactInfo": "A"}),
        403,
        "CSRF_FAILED",
    )
    assert_error(await b.request("PUT", AVATAR, headers=headers, files=REMOVE), 403, "CSRF_FAILED")
    assert (await b.request("GET", PROFILE)).json()["data"] == profile
    assert (await b.request("GET", url)).content == png(12)


@pytest.mark.parametrize("failure", ["conflict", "unknown", "storage"])
async def test_operation_failures_return_negotiated_safe_envelopes(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
    app: FastAPI,
) -> None:
    browser, _ = await signed_in(client, account_db)

    async def commit(db: AsyncSession) -> None:
        if failure == "conflict":
            cause = sqlite3.OperationalError("busy")
            cause.sqlite_errorcode = sqlite3.SQLITE_BUSY
            raise OperationalError(None, None, cause)
        raise OSError("internal failure")

    if failure == "storage":
        # A regular file at the configured root prevents creation of a private batch.
        await asyncio.to_thread(app.state.settings.upload_storage_root.touch)
    else:
        monkeypatch.setattr(AsyncSession, "commit", commit)
    status, code = (
        (409, "ACCOUNT_UPDATE_CONFLICT") if failure == "conflict" else (500, "INTERNAL_ERROR")
    )
    messages = []
    for language in [None, "zh-TW"]:
        response = await browser.request(
            "PUT",
            AVATAR,
            csrf=True,
            files=FORM + [("avatar", ("a.png", png()))],
            headers={"Accept-Language": language} if language else {},
        )
        messages.append(assert_error(response, status, code)["message"])
        assert response.headers["Content-Language"] == (language or "en")
        assert "internal failure" not in response.text
        assert "begin_failed" not in response.text
        assert str(app.state.settings.upload_storage_root) not in response.text
    assert messages[0] != messages[1]


async def test_disconnected_image_response_closes_the_open_file(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    browser, user = await signed_in(client, account_db)
    response = await browser.request(
        "PUT", AVATAR, csrf=True, files=FORM + [("avatar", ("a.png", png()))]
    )
    assert response.status_code == 200
    url = avatar_url(user.id, (await reload_user(account_db, user.id)).avatar_url)
    assert url
    opened: list[BinaryIO] = []
    fdopen = os.fdopen

    def observe_fdopen(descriptor: int, mode: str) -> BinaryIO:
        stream = fdopen(descriptor, mode)
        opened.append(stream)
        return stream

    monkeypatch.setattr(os, "fdopen", observe_fdopen)
    cookie = "; ".join(f"{key}={value}" for key, value in browser.cookies.items()).encode()

    async def receive() -> Message:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def dropped(message: Message) -> None:
        if message["type"] == "http.response.body":
            assert message["body"] == png()
            raise OSError("client disconnected")

    with pytest.raises(ClientDisconnect):
        await app(
            {
                "type": "http",
                "asgi": {"spec_version": "2.4"},
                "method": "GET",
                "path": AVATAR,
                "query_string": url.split("?", 1)[1].encode(),
                "headers": [(b"cookie", cookie)],
                "scheme": "http",
                "http_version": "1.1",
                "client": ("127.0.0.1", 0),
                "server": ("testserver", 80),
            },
            receive,
            dropped,
        )
    (stream,) = opened
    assert stream.closed
