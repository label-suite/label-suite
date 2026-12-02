"""Integration tests for the two Email paths of ``POST /api/v1/registrations`` (task 3.3).

Through the production app on the test database, spec ``self-registration``:
"兩條 Email 路徑的回應與工作量相同", "兩種信的內容" (endpoint layer, both
``Accept-Language`` values), "同一個 Email 每小時最多寄五次" (the count-based scenarios),
"寄信佇列無法使用時撤回這次送出" (the submit side), "背景寄送最後失敗不另外通知" (the
backend side) and "註冊不碰任務資料" (the submit half). Spec ``runtime-config``
"結尾斜線去掉後組成連結" at the endpoint. Time-shifted scenarios are in
``test_registration_submit_timing.py``.
"""

import re
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import pytest
from fastapi import FastAPI
from kombu.exceptions import OperationalError
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.tokens import hash_token
from app.mail import tasks as mail_tasks
from app.main import create_app
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    PUBLIC_BASE_URL,
    REGISTRATIONS_PATH,
    mail_settings,
    masked,
    queued_mails,
    registration_rows,
    serve,
)
from tests.support.resend import FakeResend

pytestmark = pytest.mark.integration

TAKEN = "taken@example.com"
FRESH = "fresh@example.com"


async def _post(http: httpx.AsyncClient, email: str, **headers: str) -> httpx.Response:
    return await http.post(REGISTRATIONS_PATH, json={**BODY, "email": email}, headers=headers)


# --- 兩條 Email 路徑的回應與工作量相同 --------------------------------------------------


async def test_both_paths_answer_the_same_bytes_and_do_the_same_work(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S16] Both paths answer the same bytes and do the same work."""

    await add_user(account_db, email=TAKEN)

    taken = await _post(registration_client, TAKEN)
    fresh = await _post(registration_client, FRESH)

    assert (taken.status_code, fresh.status_code) == (202, 202)
    assert taken.json()["data"] == {"email": TAKEN}
    assert fresh.json()["data"] == {"email": FRESH}
    assert masked(taken, TAKEN) == masked(fresh, FRESH)
    assert sorted(r.email for r in await registration_rows(account_db)) == [FRESH, TAKEN]
    mails = queued_mails(publish)
    assert [(m.to, m.kind) for m in mails] == [(TAKEN, "registration"), (FRESH, "registration")]


@pytest.mark.parametrize("state", ["inactive", "google_only"])
async def test_an_inactive_or_google_only_account_gets_the_existing_account_mail(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    state: str,
) -> None:
    """[01-02-S46][01-02-S47] An inactive or Google-only account gets the existing-account mail."""

    await add_user(
        account_db,
        email=TAKEN,
        is_active=state != "inactive",
        plain=None if state == "google_only" else "Correct-Horse-7",
        google_subject="google-sub" if state == "google_only" else None,
    )
    await add_user(account_db, email="active@example.com")

    response = await _post(registration_client, TAKEN)
    await _post(registration_client, "active@example.com")

    assert response.status_code == 202
    mail, reference = queued_mails(publish)
    assert (mail.subject, mail.text, mail.html) == (
        reference.subject,
        reference.text,
        reference.html,
    )
    assert re.findall(r"https?://\S+", mail.text) == [f"{PUBLIC_BASE_URL}/account/forgot-password"]
    assert "停用" not in mail.text and "Google" not in mail.text


# --- 兩種信的內容（端點層） ------------------------------------------------------------


def _chinese_first(text: str, chinese: str, english: str) -> bool:
    return 0 <= text.index(chinese) < text.index(english)


async def test_the_verification_mail_is_bilingual_whatever_the_page_language(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S48] The verification mail is bilingual whatever the page language."""

    await _post(registration_client, FRESH, **{"Accept-Language": "en"})

    [mail] = queued_mails(publish)
    assert _chinese_first(mail.subject, "註冊", "registration")
    assert _chinese_first(mail.text, "完成註冊", "complete your")
    links = re.findall(r"https?://\S+", mail.text)
    assert links and len(set(links)) == 1
    parts = urlsplit(links[0])
    assert f"{parts.scheme}://{parts.netloc}" == PUBLIC_BASE_URL
    assert (parts.path, parts.query) == ("/account/verify-email", "")
    assert parts.fragment.startswith("token=") and len(parts.fragment) > len("token=")
    [row] = await registration_rows(account_db)
    assert hash_token(parts.fragment.removeprefix("token=")) == row.token_hash


async def test_the_existing_account_mail_is_bilingual_with_only_the_forgot_password_link(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S49] The existing account mail is bilingual with only the forgot password link."""

    await add_user(account_db, email=TAKEN, name="帳號本人")

    await _post(registration_client, TAKEN, **{"Accept-Language": "zh-TW"})

    [mail] = queued_mails(publish)
    assert _chinese_first(mail.subject, "帳號", "account")
    assert _chinese_first(mail.text, "已經有帳號", "already has an account")
    assert mail.html is not None
    link = f"{PUBLIC_BASE_URL}/account/forgot-password"
    assert re.findall(r"https?://[^\s<>\"']+", mail.text) == [link]
    assert re.findall(r"https?://[^\s<>\"']+", mail.html) == [link]
    assert "verify-email" not in mail.text + mail.html
    for part in (mail.subject, mail.text, mail.html):
        assert BODY["name"] not in part and "帳號本人" not in part


async def test_the_name_is_escaped_in_the_html_of_the_mail(
    registration_client: httpx.AsyncClient, publish: PublishSpy
) -> None:
    await registration_client.post(
        REGISTRATIONS_PATH, json={**BODY, "name": "<script>alert(1)</script>"}
    )

    [mail] = queued_mails(publish)
    assert mail.html is not None
    assert "&lt;script&gt;" in mail.html and "<script>" not in mail.html


async def test_a_trailing_slash_on_the_public_address_is_dropped_in_the_link(
    tmp_path: Path, migrated_engine: AsyncEngine, publish: PublishSpy
) -> None:
    app = create_app(mail_settings(tmp_path, public_base_url="https://labels.example.test/suite/"))

    async with serve(app) as http:
        await _post(http, FRESH)

    [mail] = queued_mails(publish)
    [link] = set(re.findall(r"https?://\S+", mail.text))
    assert link.startswith("https://labels.example.test/suite/account/verify-email#token=")
    assert "//" not in link.removeprefix("https://")


# --- 同一個 Email 每小時最多寄五次 -----------------------------------------------------


async def test_the_sixth_submission_within_the_hour_is_answered_but_not_mailed(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S44] The sixth submission within the hour is answered but not mailed."""

    accepted = [await _post(registration_client, FRESH) for _ in range(5)]

    sixth = await _post(registration_client, FRESH)

    assert sixth.status_code == 202
    assert {masked(r) for r in accepted} == {masked(sixth)}
    assert len(await registration_rows(account_db)) == 5
    assert len(queued_mails(publish)) == 5


async def test_over_the_limit_both_paths_still_look_the_same(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S45] Over the limit both paths still look the same."""

    await add_user(account_db, email=TAKEN)
    for _ in range(5):
        await _post(registration_client, TAKEN)
        await _post(registration_client, FRESH)
    publish.calls.clear()

    taken = await _post(registration_client, TAKEN)
    fresh = await _post(registration_client, FRESH)

    assert (taken.status_code, fresh.status_code) == (202, 202)
    assert masked(taken, TAKEN) == masked(fresh, FRESH)
    assert publish.calls == []
    assert len(await registration_rows(account_db)) == 10


# --- 寄信佇列無法使用時撤回這次送出（送出那一側） ----------------------------------------


async def test_a_refused_queue_answers_503_and_keeps_no_row_on_both_paths(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=TAKEN)
    publish.error = OperationalError("broker down")

    taken = await _post(registration_client, TAKEN)
    fresh = await _post(registration_client, FRESH)

    for response in (taken, fresh):
        assert response.status_code == 503
        envelope = response.json()
        assert envelope["code"] == "ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE"
        assert envelope["message"] == "The platform is not responding. Please try again later."
        assert envelope["data"] is None
    assert masked(taken) == masked(fresh)
    assert await registration_rows(account_db) == []


async def test_a_refused_queue_does_not_restore_the_link_it_invalidated(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await _post(registration_client, FRESH)
    publish.error = OperationalError("broker down")

    response = await _post(registration_client, FRESH, **{"Accept-Language": "en"})

    assert response.status_code == 503
    assert response.json()["message"] == "The platform is not responding. Please try again later."
    [first] = await registration_rows(account_db)
    assert first.invalidated_at is not None


# --- 背景寄送最後失敗不另外通知（後端那一側） --------------------------------------------


async def test_a_mail_that_finally_fails_does_not_change_the_accepted_submission(
    registration_client: httpx.AsyncClient,
    registration_app: FastAPI,
    account_db: AsyncSession,
    publish: PublishSpy,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    resend = FakeResend()
    resend.install(monkeypatch)
    resend.script(503, 503, 503, 503)
    response = await _post(registration_client, FRESH)
    [(body, _)] = publish.calls

    task = registration_app.state.celery_app.tasks[mail_tasks.SEND_MAIL_TASK_NAME]
    task.apply(kwargs=body[1])

    assert response.status_code == 202
    assert len(resend.requests) == 4
    [row] = await registration_rows(account_db)
    assert (row.used_at, row.invalidated_at) == (None, None)
    assert len(publish.calls) == 1


# --- 註冊不碰任務資料（送出那一半） ----------------------------------------------------


async def test_a_submission_reads_and_writes_only_account_tables(
    registration_client: httpx.AsyncClient,
    registration_app: FastAPI,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    await add_user(account_db, email=TAKEN)
    statements: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(statement.lower())

    engine = registration_app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        taken = await _post(registration_client, TAKEN)
        fresh = await _post(registration_client, FRESH)
    finally:
        event.remove(engine, "before_cursor_execute", record)

    tables = {t for s in statements for t in re.findall(r"(?:from|into|update|join)\s+(\w+)", s)}
    assert tables <= {"users", "account_registration_request"}
    for response in (taken, fresh):
        assert list(response.json()["data"]) == ["email"]
    for mail in queued_mails(publish):
        assert set(mail.to_task_payload()) == {"to", "subject", "text", "html", "kind"}
        assert mail.kind == "registration"
        for word in ("task", "dataset", "answer", "ground", "任務", "資料集", "答案"):
            assert word not in (mail.text + (mail.html or "")).lower()
