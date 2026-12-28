"""Sending an invitation again while something else happens to it (spec task-invitations "舊連結在
重寄的同時送出", "兩人同時重寄只有一封有效"; design D1).

Both requests run on their own connections and stand at the task's lock together, each having
read the invitation as it was. PostgreSQL hands the lock over in the order they asked, so there the
winner is known; SQLite does not, so there each case checks whichever of the two answers came out.
"""

import asyncio
import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.browser import Browser
from tests.support.invitations import (
    ACCEPTED,
    LINK_INVALID,
    NOTHING_TO_SAY,
    accept,
    code_hash,
    outcomes,
    sent_codes,
)
from tests.support.resend import FakeResend
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_lock import held_task, start_waiting, touch
from tests.support.task_members import add_invitation, json_request, overview, resend_path
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

FIRST = "CANARY-first-code"
AMY = "amy@example.com"


class Scene:
    """A task with two leaders and a pending invitation of Amy as an annotator."""

    def __init__(
        self, leaders: tuple[Browser, Browser], amy: Browser, task_id: uuid.UUID, row: uuid.UUID
    ) -> None:
        self.leaders, self.amy, self.task_id, self.row = leaders, amy, task_id, row

    async def send_again(self, leader: int = 0) -> httpx.Response:
        return await json_request(self.leaders[leader], "POST", resend_path(self.task_id, self.row))

    async def rows(self) -> list[tuple[str, str]]:
        items = (await overview(self.leaders[0], self.task_id))["members"]["items"]
        return [(r["kind"], r["status"]) for r in items if r["taskRole"] == "annotator"]


async def _scene(client: httpx.AsyncClient, db: AsyncSession) -> Scene:
    leader, task_id = await create_task(client, db)
    second = await sign_in(client, db, "second@example.com", Role(task_id, "project_leader"))
    inviter = await user_id_of(db, "leader@example.com")
    row = await add_invitation(db, task_id, AMY, "annotator", inviter, token=FIRST)
    return Scene((leader, second), await sign_in(client, db, AMY), task_id, row.id)


@pytest.mark.parametrize("first", ["resend", "accept"])
async def test_an_old_link_presented_while_it_is_being_replaced(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    resend: FakeResend,
    first: str,
) -> None:
    """Scenario: 舊連結在重寄的同時送出. Both have read the invitation before either locks."""
    scene = await _scene(mail_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        if first == "resend":
            sending = await start_waiting(migrated_engine, scene.send_again())
            accepting = await start_waiting(migrated_engine, accept(scene.amy, FIRST))
        else:
            accepting = await start_waiting(migrated_engine, accept(scene.amy, FIRST))
            sending = await start_waiting(migrated_engine, scene.send_again())
    sent, accepted = await asyncio.gather(sending, accepting)

    (code,) = sent_codes(resend)
    joined = accepted.json()["data"] == ACCEPTED
    if migrated_engine.dialect.name == "postgresql":
        assert joined is (first == "accept"), "the lock was not handed over in turn"
    if joined:
        assert sent.status_code == 404, sent.text
        assert await scene.rows() == [("membership", "active")]
        assert (await accept(scene.amy, code)).json()["data"] == NOTHING_TO_SAY
        assert sorted((await outcomes(audit_db)).values()) == ["accepted", "not_recorded"]
    else:
        assert sent.status_code == 201, sent.text
        assert accepted.json()["data"] == LINK_INVALID
        assert await scene.rows() == [("invitation", "invited")]
        assert (await accept(scene.amy, code)).json()["data"] == ACCEPTED


async def test_two_leaders_sending_again_at_once_leave_one_working_link(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    resend: FakeResend,
) -> None:
    """Scenario: 兩人同時重寄只有一封有效."""
    scene = await _scene(mail_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        one = await start_waiting(migrated_engine, scene.send_again(0))
        other = await start_waiting(migrated_engine, scene.send_again(1))
    responses = await asyncio.gather(one, other)

    assert [response.status_code for response in responses] == [201, 201]
    assert await scene.rows() == [("invitation", "invited")]
    ended = await outcomes(audit_db)
    codes = sent_codes(resend)
    replaced = [code for code in codes if code_hash(code) in ended]
    (working,) = (code for code in codes if code not in replaced)
    assert ended == {code_hash(FIRST): "resent", code_hash(replaced[0]): "resent"}
    if migrated_engine.dialect.name == "postgresql":
        assert working == codes[1], "the later record did not win"
    for dead in (FIRST, *replaced):
        assert (await accept(scene.amy, dead)).json()["data"] == LINK_INVALID
    assert (await accept(scene.amy, working)).json()["data"] == ACCEPTED
