"""Integration tests for ``POST /api/v1/password-reset-requests`` (reset-password task 2.4).

Through the production app on the test database (both tiers), spec ``password-reset``:
"申請端點一律回相同的受理回應" (all scenarios; the timing half of "信在回應送出之後才排入"
is the router unit test's, here only "exactly one mail once the response is back"),
"申請端點的欄位驗證" (endpoint layer), "哪些帳號會收到重設密碼信" (the login half of the
Google-only scenario is task 3.1's), "同一個 Email 每小時最多受理五次" (the count-based
scenarios), "重設密碼信的內容" (endpoint layer), the issuing side of "重設連結三十分鐘內
有效且只能用一次", the request half of "兩頁與三個端點不揭露帳號資料" → "權杖不進一般紀錄",
and the request half of "用一次性連結設定密碼不碰任務資料". Time-shifted scenarios are in
``test_password_reset_request_timing.py``. Nothing under ``app`` is replaced.
"""

import io
import logging
import re
from collections.abc import Callable, Iterator
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import pytest
from fastapi import FastAPI
from kombu.exceptions import OperationalError
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.core.tokens import hash_token
from app.main import create_app
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.password_reset import (
    RESET_REQUESTS_PATH,
    mailed_link_value,
    reset_links,
    reset_requests,
)
from tests.support.registration import PUBLIC_BASE_URL, mail_settings, masked, queued_mails, serve

pytestmark = pytest.mark.integration

OWNER = "owner@example.com"
NOBODY = "nobody@example.com"
FORBIDDEN = ("30 分鐘", "30 minutes", "分鐘", "minutes", "停用", "disabled", "Google")
URL = re.compile(r"https?://[^\s<>\"']+")


async def _post(http: httpx.AsyncClient, email: str, **headers: str) -> httpx.Response:
    return await http.post(RESET_REQUESTS_PATH, json={"email": email}, headers=headers)


def _accepted(response: httpx.Response) -> None:
    assert response.status_code == 202, response.text
    envelope = response.json()
    assert (envelope["success"], envelope["data"]) == (True, {})
    assert "set-cookie" not in response.headers
    assert "location" not in response.headers


class _Collector(logging.Handler):
    """Collects every message the root logger handles."""

    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.messages: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.messages.append(record.getMessage())


@pytest.fixture
def root_collector() -> Iterator[_Collector]:
    collector = _Collector()
    root = logging.getLogger()
    root.addHandler(collector)
    try:
        yield collector
    finally:
        root.removeHandler(collector)


# --- 申請端點一律回相同的受理回應 ------------------------------------------------------


async def test_both_email_paths_answer_the_same_bytes(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-03-S04] Both email paths answer the same bytes."""

    await add_user(account_db, email=OWNER)

    owner = await _post(registration_client, OWNER)
    nobody = await _post(registration_client, NOBODY)

    _accepted(owner)
    _accepted(nobody)
    assert masked(owner) == masked(nobody)
    assert sorted(r.email for r in await reset_requests(account_db)) == [NOBODY, OWNER]


async def test_exactly_one_reset_mail_is_handed_over_once_the_response_is_back(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    response = await _post(registration_client, OWNER)

    _accepted(response)
    assert [(m.to, m.kind) for m in queued_mails(publish)] == [(OWNER, "password_reset")]


async def test_a_refused_queue_changes_nothing_in_the_answer_and_still_counts(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-03-S32] A refused queue changes nothing in the answer and still counts."""

    await add_user(account_db, email=OWNER)
    normal = await _post(registration_client, OWNER)
    publish.error = OperationalError("broker down")

    refused = await _post(registration_client, OWNER)

    _accepted(refused)
    assert masked(refused) == masked(normal)
    assert len(await reset_requests(account_db)) == 2
    first, second = await reset_links(account_db)
    assert first.invalidated_at is not None
    assert (second.used_at, second.invalidated_at) == (None, None)


@pytest.fixture
def unmailed_settings(tmp_path: Path) -> Callable[[str | None], Settings]:
    def build(public_base_url: str | None) -> Settings:
        return mail_settings(
            tmp_path, resend_api_key=None, mail_from=None, public_base_url=public_base_url
        )

    return build


@pytest.mark.parametrize(
    ("public_base_url", "prefix"),
    [
        (PUBLIC_BASE_URL, f"{PUBLIC_BASE_URL}/account/reset-password#token="),
        (None, "/account/reset-password#token="),
    ],
    ids=["public_base_url", "no_public_base_url"],
)
async def test_without_a_mail_service_the_link_goes_to_the_unsent_channel_only(
    unmailed_settings: Callable[[str | None], Settings],
    migrated_engine: AsyncEngine,
    account_db: AsyncSession,
    publish: PublishSpy,
    root_collector: _Collector,
    capture_logs: Callable[[Settings], io.StringIO],
    capsys: pytest.CaptureFixture[str],
    public_base_url: str | None,
    prefix: str,
) -> None:
    await add_user(account_db, email=OWNER)
    settings = unmailed_settings(public_base_url)
    app = create_app(settings)

    async with serve(app) as http:
        general = capture_logs(settings)
        response = await _post(http, OWNER)

    _accepted(response)
    err = capsys.readouterr().err
    lines = [line for line in err.splitlines() if "logger=app.mail.unsent_link" in line]
    assert len(lines) == 1 and "kind=password_reset" in lines[0]
    link = lines[0].split("link=", 1)[1].strip()
    assert link.startswith(prefix)
    value = link.removeprefix(prefix)
    assert value and "&" not in value
    [row] = await reset_links(account_db)
    assert row.token_hash == hash_token(value)
    assert publish.calls == []
    assert value not in general.getvalue()
    assert not [m for m in root_collector.messages if value in m]


# --- 申請端點的欄位驗證（端點層） --------------------------------------------------------


def _errors(response: httpx.Response) -> list[tuple[str, str, str]]:
    assert response.status_code == 422, response.text
    envelope = response.json()
    assert envelope["code"] == "VALIDATION_FAILED"
    return [(e["location"], e["field"], e["code"]) for e in envelope["errors"]]


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, ("body", "email", "missing")),
        ({"email": "   "}, ("body", "email", "string_too_short")),
        ({"email": "a" * 1025}, ("body", "email", "string_too_long")),
        ({"email": "a@example.com", "name": "x"}, ("body", "name", "extra_forbidden")),
    ],
    ids=["missing", "spaces", "1025", "undeclared"],
)
async def test_an_invalid_body_gets_422_and_writes_nothing(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    body: dict[str, str],
    expected: tuple[str, str, str],
) -> None:
    response = await registration_client.post(RESET_REQUESTS_PATH, json=body)

    assert expected in _errors(response)
    assert await reset_requests(account_db) == []
    assert publish.calls == []


async def test_a_body_that_is_not_json_gets_422(registration_client: httpx.AsyncClient) -> None:
    response = await registration_client.post(
        RESET_REQUESTS_PATH, content=b'{"email":', headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"


async def test_an_email_too_long_once_normalised_is_accepted_but_not_recorded(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    reference = await _post(registration_client, NOBODY)
    too_long = "a" * 243 + "@example.com"

    response = await _post(registration_client, too_long)

    _accepted(response)
    assert masked(response) == masked(reference)
    assert [r.email for r in await reset_requests(account_db)] == [NOBODY]
    assert publish.calls == []


# --- 哪些帳號會收到重設密碼信 -----------------------------------------------------------


@pytest.mark.parametrize("state", ["google_only", "invitee"])
async def test_an_account_without_a_local_password_still_gets_the_mail(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    state: str,
) -> None:
    """[01-03-S45][01-03-S47] An account without a local password still gets the mail."""

    user = await add_user(
        account_db,
        email=OWNER,
        plain=None,
        google_subject="google-sub" if state == "google_only" else None,
    )

    response = await _post(registration_client, OWNER)

    _accepted(response)
    [mail] = queued_mails(publish)
    assert (mail.to, mail.kind) == (OWNER, "password_reset")
    [link] = await reset_links(account_db)
    assert (link.user_id, link.purpose) == (user.id, "reset")


@pytest.mark.parametrize("state", ["inactive", "anonymized"])
async def test_an_account_that_may_not_sign_in_gets_no_mail_and_no_link(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    state: str,
) -> None:
    """[01-03-S48][01-03-S49] An account that may not sign in gets no mail and no link."""

    await add_user(
        account_db,
        email=OWNER,
        is_active=state != "inactive",
        anonymized=state == "anonymized",
    )
    reference = await _post(registration_client, NOBODY)

    response = await _post(registration_client, OWNER)

    _accepted(response)
    assert masked(response) == masked(reference)
    assert publish.calls == []
    assert await reset_links(account_db) == []
    assert sorted(r.email for r in await reset_requests(account_db)) == [NOBODY, OWNER]


async def test_case_and_surrounding_spaces_do_not_affect_the_lookup(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    response = await _post(registration_client, " Owner@Example.COM")

    _accepted(response)
    assert [m.to for m in queued_mails(publish)] == [OWNER]
    assert [r.email for r in await reset_requests(account_db)] == [OWNER]


# --- 同一個 Email 每小時最多受理五次 ---------------------------------------------------


async def test_the_sixth_request_within_the_hour_is_answered_but_not_mailed(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-03-S19][01-03-S36][01-05-S46] The sixth request in the hour is not mailed."""

    await add_user(account_db, email=OWNER)
    accepted = [await _post(registration_client, OWNER) for _ in range(5)]
    fifth_value = mailed_link_value(queued_mails(publish)[-1])

    sixth = await _post(registration_client, OWNER)

    _accepted(sixth)
    assert {masked(r) for r in accepted} == {masked(sixth)}
    assert len(queued_mails(publish)) == 5
    assert len(await reset_requests(account_db)) == 5
    links = await reset_links(account_db)
    assert len(links) == 5
    [open_link] = [link for link in links if link.invalidated_at is None]
    assert open_link.token_hash == hash_token(fifth_value)
    assert open_link.used_at is None


async def test_over_the_limit_an_account_and_no_account_look_the_same(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)
    for _ in range(5):
        await _post(registration_client, OWNER)
        await _post(registration_client, NOBODY)
    publish.calls.clear()

    owner = await _post(registration_client, OWNER)
    nobody = await _post(registration_client, NOBODY)

    _accepted(owner)
    _accepted(nobody)
    assert masked(owner) == masked(nobody)
    assert publish.calls == []
    assert len(await reset_requests(account_db)) == 10


# --- 重設密碼信的內容（端點層） --------------------------------------------------------


def _chinese_first(text: str, chinese: str, english: str) -> bool:
    return 0 <= text.index(chinese) < text.index(english)


async def test_the_reset_mail_is_bilingual_whatever_the_page_language(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    await _post(registration_client, OWNER, **{"Accept-Language": "en"})

    [mail] = queued_mails(publish)
    assert _chinese_first(mail.subject, "重設", "Reset")
    assert _chinese_first(mail.text, "設定新密碼", "set a new password")
    links = set(URL.findall(mail.text))
    assert len(links) == 1
    parts = urlsplit(links.pop())
    assert f"{parts.scheme}://{parts.netloc}" == PUBLIC_BASE_URL
    assert (parts.path, parts.query) == ("/account/reset-password", "")
    assert parts.fragment.startswith("token=") and len(parts.fragment) > len("token=")
    assert "purpose" not in parts.fragment
    [row] = await reset_links(account_db)
    assert row.token_hash == hash_token(parts.fragment.removeprefix("token="))


async def test_the_mail_states_no_lifetime_or_account_state_and_is_the_same_for_both(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(
        account_db, email="google@example.com", name="谷歌用戶", plain=None, google_subject="sub"
    )
    await add_user(account_db, email="invitee@example.com", name="受邀的人", plain=None)

    await _post(registration_client, "google@example.com")
    await _post(registration_client, "invitee@example.com")

    google, invitee = queued_mails(publish)
    stripped = []
    for mail in (google, invitee):
        assert mail.html is not None
        value = mailed_link_value(mail)
        parts = [p.replace(value, "-") for p in (mail.subject, mail.text, mail.html)]
        for part in parts:
            for word in (*FORBIDDEN, "谷歌用戶", "受邀的人", mail.to):
                assert word not in part
        stripped.append(parts)
    assert stripped[0] == stripped[1]


# --- 重設連結三十分鐘內有效（產生端） --------------------------------------------------


async def test_a_new_reset_link_expires_thirty_minutes_after_it_was_issued(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    await _post(registration_client, OWNER)

    [link] = await reset_links(account_db)
    [request_row] = await reset_requests(account_db)
    assert (link.expires_at - link.created_at).total_seconds() == 30 * 60
    assert link.created_at == request_row.created_at


# --- 權杖不進一般紀錄（申請那一半） ----------------------------------------------------


async def test_neither_the_link_value_nor_the_recipient_reaches_the_general_log(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    root_collector: _Collector,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    await add_user(account_db, email=OWNER)
    general = capture_logs(registration_app.state.settings)

    await _post(registration_client, OWNER)

    value = mailed_link_value(queued_mails(publish)[0])
    output = general.getvalue() + "\n".join(root_collector.messages)
    assert "kind=password_reset" in output
    assert value not in output
    assert OWNER not in output


# --- 用一次性連結設定密碼不碰任務資料（申請那一半） ------------------------------------


async def test_a_request_reads_and_writes_only_account_tables(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    await add_user(account_db, email=OWNER)
    statements: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(statement.lower())

    engine = registration_app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        owner = await _post(registration_client, OWNER)
        nobody = await _post(registration_client, NOBODY)
    finally:
        event.remove(engine, "before_cursor_execute", record)

    tables = {t for s in statements for t in re.findall(r"(?:from|into|update|join)\s+(\w+)", s)}
    assert tables <= {"users", "account_password_reset_request", "account_password_token"}
    for response in (owner, nobody):
        assert response.json()["data"] == {}
    [mail] = queued_mails(publish)
    assert set(mail.to_task_payload()) == {"to", "subject", "text", "html", "kind"}
    for word in ("task", "dataset", "answer", "ground", "任務", "資料集", "答案"):
        assert word not in (mail.text + (mail.html or "")).lower()
