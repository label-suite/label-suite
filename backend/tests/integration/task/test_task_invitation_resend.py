"""Sending an invitation again (spec task-invitations "重寄邀請換掉先前的連結"; design D1, D3).

The mail goes out first, with no transaction open; only then is the new link recorded and the
earlier one ended. Whatever goes wrong after the mail leaves the invitation as it was, and leaves
a trace of the link that never took effect, so someone who joined meanwhile and opens that mail is
not told their link is invalid.
"""

import re
import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import TaskMemberInvitation, TaskMembership
from tests.support.browser import Browser
from tests.support.invitations import (
    ACCEPTED,
    LINK_INVALID,
    NOTHING_TO_SAY,
    accept,
    clock_at,
    code_hash,
    outcomes,
    sent_codes,
)
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, delete_task, sign_in, user_id_of
from tests.support.task_members import (
    MEMBER_KEYS,
    add_invitation,
    invitation_path,
    json_request,
    overview,
    resend_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

FIRST = "CANARY-first-code"
AMY = "amy@example.com"
SECOND = "second@example.com"


class Scene:
    """A task whose leader invited Amy as an annotator some time ago."""

    def __init__(
        self, db: AsyncSession, leader: Browser, amy: Browser, task_id: uuid.UUID, row: uuid.UUID
    ) -> None:
        self.db, self.leader, self.amy = db, leader, amy
        self.task_id, self.invitation_id = task_id, row

    async def send_again(self, browser: Browser | None = None) -> httpx.Response:
        path = resend_path(self.task_id, self.invitation_id)
        return await json_request(browser or self.leader, "POST", path)

    async def rows(self) -> list[dict[str, Any]]:
        """Return the member rows below the first leader's."""
        items: list[dict[str, Any]] = (await overview(self.leader, self.task_id))["members"][
            "items"
        ]
        return items[1:]

    async def stored(self) -> tuple[Any, ...]:
        """Return everything the invitation's row holds, as committed now."""
        await self.db.rollback()
        table = TaskMemberInvitation.__table__
        return tuple((await self.db.execute(select(table))).one())

    async def change(self, why: str) -> None:
        """Let something happen to the task, the invitation or the second leader."""
        if why == "archived":
            assert (await delete_task(self.leader, self.task_id)).status_code == 204
        elif why == "accepted":
            assert (await accept(self.amy, FIRST)).json()["data"] == ACCEPTED
        elif why == "removed":
            path = invitation_path(self.task_id, self.invitation_id)
            assert (await json_request(self.leader, "DELETE", path)).status_code == 204
        else:
            await self.db.execute(
                update(TaskMembership)
                .where(TaskMembership.user_id == await user_id_of(self.db, SECOND))
                .values(task_role="reviewer")
            )
            await self.db.commit()


async def _scene(client: httpx.AsyncClient, db: AsyncSession, *, days: float = 3) -> Scene:
    leader, task_id = await create_task(client, db, name="Sentiment")
    inviter = await user_id_of(db, "leader@example.com")
    row = await add_invitation(
        db, task_id, AMY, "annotator", inviter, token=FIRST, sent_ago=timedelta(days=days)
    )
    amy = await sign_in(client, db, AMY)
    return Scene(db, leader, amy, task_id, row.id)


async def test_sending_again_mails_a_new_link_and_keeps_the_row(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 重寄邀請寄出新的信."""
    scene = await _scene(mail_client, audit_db)
    (before,) = await scene.rows()

    response = await scene.send_again()

    assert response.status_code == 201, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Location" not in response.headers
    data = response.json()["data"]
    assert set(data) == MEMBER_KEYS
    assert data == before
    assert (data["status"], data["email"]) == ("invited", AMY)
    (mail,) = resend.requests
    assert mail.body["to"] == [AMY]
    assert "這個連結 7 天內有效。" in mail.body["text"]
    (code,) = sent_codes(resend)
    assert code not in (FIRST, "")
    assert code not in response.text and code_hash(code) not in response.text
    assert await scene.rows() == [before]
    assert await outcomes(audit_db) == {code_hash(FIRST): "resent"}


async def test_the_earlier_links_stop_working_and_the_last_one_works(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 重寄後先前的連結失效, for every earlier mail."""
    scene = await _scene(mail_client, audit_db)
    assert (await scene.send_again()).status_code == 201
    assert (await scene.send_again()).status_code == 201
    second, third = sent_codes(resend)

    answers = [(await accept(scene.amy, code)).json()["data"] for code in (FIRST, second, third)]

    assert answers == [LINK_INVALID, LINK_INVALID, ACCEPTED]
    assert (await accept(scene.amy, FIRST)).json()["data"] == NOTHING_TO_SAY


async def test_an_expired_invitation_sent_again_lets_the_person_in(
    mail_app: FastAPI, mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[03-03-S406] Scenario: 過期後重寄可以加入."""
    scene = await _scene(mail_client, audit_db, days=8)
    assert [row["status"] for row in await scene.rows()] == ["invitation_expired"]

    assert (await scene.send_again()).status_code == 201
    (code,) = sent_codes(resend)
    with clock_at(mail_app, utc_now() + timedelta(days=6)):
        response = await accept(scene.amy, code)

    assert response.json()["data"] == ACCEPTED
    assert [(row["kind"], row["status"]) for row in await scene.rows()] == [
        ("membership", "active")
    ]


async def test_a_mail_that_did_not_go_out_leaves_the_invitation_as_it_was(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 重寄沒有寄出時邀請不變."""
    scene = await _scene(mail_client, audit_db)
    before = await scene.stored()
    resend.script(500)

    failed = await scene.send_again()

    assert_error(failed, 503, "TASK_MEMBER_INVITATION_NOT_SENT")
    assert len(resend.requests) == 1
    assert await scene.stored() == before
    assert (await accept(scene.amy, FIRST)).json()["data"] == ACCEPTED


async def test_a_mail_that_arrived_after_all_does_not_call_a_member_uninvited(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 寄信逾時而信其實送到. The stand-in keeps the mail, then times out."""
    scene = await _scene(mail_client, audit_db)
    before = await scene.stored()
    ben = await sign_in(mail_client, audit_db, "ben@example.com")
    resend.script(httpx.ReadTimeout)

    failed = await scene.send_again()
    unchanged = await scene.stored()
    (late,) = sent_codes(resend)
    joined = await accept(scene.amy, FIRST)

    assert_error(failed, 503, "TASK_MEMBER_INVITATION_NOT_SENT")
    assert unchanged == before
    assert joined.json()["data"] == ACCEPTED
    assert (await accept(scene.amy, late)).json()["data"] == NOTHING_TO_SAY
    assert (await accept(ben, late)).json()["data"] == LINK_INVALID
    assert (await outcomes(audit_db))[code_hash(late)] == "not_recorded"


@pytest.mark.parametrize("why", ["accepted", "removed"])
async def test_an_invitation_that_is_gone_is_not_sent_again(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend, why: str
) -> None:
    """Scenario: 重寄時對方已經接受, or the invitation was removed."""
    scene = await _scene(mail_client, audit_db)
    await scene.change(why)

    assert_status(await scene.send_again(), 404, "NOT_FOUND")
    assert resend.requests == []


@pytest.mark.parametrize("why", ["archived", "no longer the leader", "accepted", "removed"])
async def test_what_changes_while_the_mail_goes_out_decides(
    mail_app: FastAPI,
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    why: str,
) -> None:
    """Scenario: 寄出之後任務被封存或失去角色, and the second half of 重寄時對方已經接受."""
    scene = await _scene(mail_client, audit_db)
    second = await sign_in(mail_client, audit_db, SECOND, Role(scene.task_id, "project_leader"))
    cleo = await sign_in(
        mail_client, audit_db, "cleo@example.com", Role(scene.task_id, "annotator")
    )
    before = await scene.stored()
    connections: list[int] = []

    async def change() -> None:
        connections.append(mail_app.state.engine.pool.checkedout())
        await scene.change(why)

    resend.while_sending(change)

    response = await scene.send_again(second)

    if why == "no longer the leader":
        assert_status(response, 403, "PERMISSION_DENIED")
    else:
        assert_status(response, 404, "NOT_FOUND")
    assert connections == [0], "a transaction was open while the mail went out"
    if why in ("archived", "no longer the leader"):
        assert await scene.stored() == before
    (code,) = sent_codes(resend)
    assert (await outcomes(audit_db))[code_hash(code)] == "not_recorded"
    assert (await accept(cleo, code)).json()["data"] == NOTHING_TO_SAY
    hers = NOTHING_TO_SAY if why == "accepted" else LINK_INVALID
    assert (await accept(scene.amy, code)).json()["data"] == hers


async def test_only_the_projects_leaders_can_send_again(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 只有專案負責人能重寄."""
    scene = await _scene(mail_client, audit_db)
    before = await scene.stored()
    task_id = scene.task_id
    reviewer = await sign_in(mail_client, audit_db, "r@example.com", Role(task_id, "reviewer"))
    annotator = await sign_in(mail_client, audit_db, "n@example.com", Role(task_id, "annotator"))
    stranger = await sign_in(mail_client, audit_db, "s@example.com")
    admin = await sign_in(mail_client, audit_db, "a@example.com", system_role="super_admin")
    other, other_task = await create_task(mail_client, audit_db, "other@example.com")

    refused = [await scene.send_again(Browser(mail_client))]
    refused += [await scene.send_again(who) for who in (reviewer, annotator, stranger, admin)]
    for path in (
        resend_path(other_task, scene.invitation_id),
        resend_path(other_task, "CANARY-not-a-uuid"),
    ):
        refused.append(await json_request(other, "POST", path))

    assert [(r.status_code, r.json()["code"]) for r in refused] == [
        (401, "AUTH_REQUIRED"),
        (403, "PERMISSION_DENIED"),
        (403, "PERMISSION_DENIED"),
        *[(404, "NOT_FOUND")] * 4,
    ]
    assert resend.requests == []
    assert await scene.stored() == before
    for response in refused:
        assert "CANARY" not in response.text and AMY not in response.text


async def test_without_a_mail_service_nothing_can_be_sent_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The server half of Scenario 沒有寄信服務時不能重寄."""
    scene = await _scene(client, account_db)
    before = await scene.stored()

    assert_error(await scene.send_again(), 409, "TASK_MEMBER_INVITATION_UNAVAILABLE")
    assert await scene.stored() == before
    assert await outcomes(account_db) == {}


async def test_the_new_code_is_in_no_log(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A mail that went out and one that did not; the traces hold hashes only."""
    scene = await _scene(mail_client, audit_db)
    resend.script(httpx.ReadTimeout, 200)
    caplog.set_level("DEBUG")

    assert (await scene.send_again()).status_code == 503
    assert (await scene.send_again()).status_code == 201
    codes = sent_codes(resend)
    assert (await accept(scene.amy, codes[0])).json()["data"] == LINK_INVALID

    assert len(codes) == 2
    ours = "\n".join(r.getMessage() for r in caplog.records if not re.match("aiosqlite", r.name))
    assert "task_invitation" in ours
    for code in codes:
        assert code not in ours
        assert code not in str(await outcomes(audit_db))
