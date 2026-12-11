"""Request, check and set end to end through the production app (reset-password task 3.1).

Both tiers, with mail caught by ``PublishSpy`` at ``kombu.Producer.publish``. Spec
``password-reset``: "哪些帳號會收到重設密碼信" → the sign-in half of "只用 Google 登入的帳號
也收到重設信"; "每個帳號同一時間只有一條可用的連結" → "再申請讓先前的連結作廢", "受邀者用
重設連結設定成功即完成設定密碼"; "兩頁與三個端點不揭露帳號資料" → the check and set half of
"權杖不進一般紀錄"; "用一次性連結設定密碼不碰任務資料" (all three scenarios: the ``data``
key sets ``{}``, ``{purpose}``, ``{purpose}`` and the queued job's keys as in
``mail-delivery``; the module-independence scenario is ``lint-imports`` plus the
``ignore_imports`` check below, which skips an exemption whose target is also inside the
account module, because an in-module allowance lets account import nothing else; the
task-field scenario reads the exported ``openapi.json``). Nothing under ``app`` is
replaced.
"""

import io
import json
import logging
import re
import tomllib
from collections.abc import Callable, Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.scripts.export_openapi import DEFAULT_OUTPUT
from tests.conftest import BACKEND_DIR
from tests.factories.accounts import add_password_link, add_user
from tests.support.browser import Browser
from tests.support.mail import PublishSpy
from tests.support.password_reset import (
    CANDIDATE,
    LINK_CHECKS_PATH,
    LINK_REDEMPTIONS_PATH,
    RESET_REQUESTS_PATH,
    check_link,
    mailed_link_value,
    redeem_link,
)
from tests.support.registration import queued_mails

pytestmark = pytest.mark.integration

OWNER = "owner@example.com"
TASK_WORDS = ("task", "dataset", "annotation", "label", "answer", "ground", "gold", "test_set")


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


async def _requested_link(http: httpx.AsyncClient, publish: PublishSpy, email: str) -> str:
    response = await http.post(RESET_REQUESTS_PATH, json={"email": email})
    assert response.status_code == 202, response.text
    return mailed_link_value(queued_mails(publish)[-1])


async def test_a_google_only_account_can_sign_in_with_the_password_it_set(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER, plain=None, google_subject="google-sub-1")

    raw = await _requested_link(registration_client, publish, OWNER)
    redeemed = await redeem_link(registration_client, raw)

    assert redeemed.json()["data"] == {"purpose": "reset"}
    assert (await Browser(registration_client).sign_in(OWNER, CANDIDATE)).status_code == 201


async def test_requesting_again_makes_the_first_mails_link_unusable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    first = await _requested_link(registration_client, publish, OWNER)
    second = await _requested_link(registration_client, publish, OWNER)

    assert (await check_link(registration_client, first)).json()["code"] == (
        "ACCOUNT_LINK_UNUSABLE"
    )
    assert (await check_link(registration_client, second)).json()["data"] == {"purpose": "reset"}


async def test_an_invitee_who_resets_has_set_a_password_and_the_invite_link_dies(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-03-S46] An invitee who resets has set a password and the invite link dies."""

    invitee = await add_user(account_db, email=OWNER, plain=None)
    invite = await add_password_link(account_db, invitee, purpose="invite")

    reset = await _requested_link(registration_client, publish, OWNER)
    redeemed = await redeem_link(registration_client, reset)

    assert redeemed.json()["data"] == {"purpose": "reset"}
    assert (await Browser(registration_client).sign_in(OWNER, CANDIDATE)).status_code == 201
    assert (await check_link(registration_client, invite)).json()["code"] == (
        "ACCOUNT_LINK_UNUSABLE"
    )


async def test_the_three_answers_and_the_queued_job_hold_only_account_and_link_fields(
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
        requested = await registration_client.post(RESET_REQUESTS_PATH, json={"email": OWNER})
        raw = mailed_link_value(queued_mails(publish)[-1])
        checked = await check_link(registration_client, raw)
        redeemed = await redeem_link(registration_client, raw)
    finally:
        event.remove(engine, "before_cursor_execute", record)

    assert set(requested.json()["data"]) == set()
    assert set(checked.json()["data"]) == {"purpose"}
    assert set(redeemed.json()["data"]) == {"purpose"}
    [(body, _)] = publish.calls
    job = json.loads(json.dumps(body))[1]
    assert set(job) == {"mail_id", "payload"}
    assert set(job["payload"]) == {"to", "subject", "text", "html", "kind"}
    assert job["payload"]["kind"] == "password_reset"
    tables = {t for s in statements for t in re.findall(r"(?:from|into|update|join)\s+(\w+)", s)}
    assert tables <= {
        "users",
        "account_password_reset_request",
        "account_password_token",
        "account_session",
        "account_email_change_request",
    }


async def test_the_link_value_never_reaches_the_general_log_on_check_and_set(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    root_collector: _Collector,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    await add_user(account_db, email=OWNER)
    general = capture_logs(registration_app.state.settings)

    raw = await _requested_link(registration_client, publish, OWNER)
    assert (await check_link(registration_client, raw)).status_code == 200
    assert (await redeem_link(registration_client, raw)).status_code == 200

    output = general.getvalue() + "\n".join(root_collector.messages)
    assert LINK_CHECKS_PATH in output and LINK_REDEMPTIONS_PATH in output
    assert raw not in output
    assert OWNER not in output


def _schema_words(document: dict[str, Any], schema: dict[str, Any], seen: set[str]) -> set[str]:
    ref = schema.get("$ref")
    if ref is not None:
        name = ref.rsplit("/", 1)[-1]
        if name in seen:
            return set()
        seen.add(name)
        return {name.lower()} | _schema_words(
            document, document["components"]["schemas"][name], seen
        )
    words: set[str] = set()
    for key, value in schema.get("properties", {}).items():
        words.add(key.lower())
        words |= _schema_words(document, value, seen)
    for nested in schema.get("anyOf", []) + schema.get("allOf", []):
        words |= _schema_words(document, nested, seen)
    if "items" in schema:
        words |= _schema_words(document, schema["items"], seen)
    return words


@pytest.mark.parametrize(
    "path", [RESET_REQUESTS_PATH, LINK_CHECKS_PATH, LINK_REDEMPTIONS_PATH], ids=lambda p: p
)
def test_the_three_operations_have_no_task_field(path: str) -> None:
    document = json.loads(DEFAULT_OUTPUT.read_text(encoding="utf-8"))
    operation = document["paths"][path]["post"]
    schemas = [operation["requestBody"]["content"]["application/json"]["schema"]]
    for status, response in operation["responses"].items():
        if status.startswith("2"):
            schemas.append(response["content"]["application/json"]["schema"])

    words = set().union(*(_schema_words(document, schema, set()) for schema in schemas))

    assert words
    assert not [w for w in words for t in TASK_WORDS if t in w]


def test_the_account_module_has_no_import_exemption() -> None:
    config = tomllib.loads((BACKEND_DIR / "pyproject.toml").read_text(encoding="utf-8"))
    contracts = config["tool"]["importlinter"]["contracts"]
    [independence] = [c for c in contracts if c["name"] == "Modules do not import each other"]

    assert (independence["type"], independence["modules"]) == ("independence", ["app.modules.*"])
    for contract in contracts:
        for ignored in contract.get("ignore_imports", []):
            importer, target = (side.strip() for side in ignored.split("->"))
            if target.startswith("app.modules.account"):
                continue
            assert "app.modules.account" not in importer, ignored
