"""How long an invitation's link works and what a dead one answers (spec task-invitations
"邀請從寄出起 7 天有效", "接受邀請只認登入者目前的 Email 且不透露任務"; design D2, D3, D4).

A link works until 7 days after the last time it was sent. A dead link answers the same to
everyone who does not hold its role in the task, whatever ended it and whoever opens it; a working
one is never used up by the wrong person. The times are fixed with ``clock_at`` or written into
the past; no test waits.
"""

import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import TaskMemberInvitation, TaskMemberInvitationTrace, TaskMembership
from tests.support.browser import Browser
from tests.support.invitations import (
    ACCEPTED,
    LINK_INVALID,
    NOTHING_TO_SAY,
    accept,
    clock_at,
    code_hash,
    outcomes,
)
from tests.support.task_list import delete_task, sign_in, user_id_of
from tests.support.task_members import (
    add_invitation,
    invitation_path,
    json_request,
    membership_path,
    memberships_path,
    overview,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

CODE = "CANARY-code-1312"
AMY = "amy@example.com"
WEEK = timedelta(days=7)
MINUTE = timedelta(minutes=1)


async def _invited(
    client: httpx.AsyncClient, db: AsyncSession, *, sent_ago: timedelta = timedelta(0)
) -> tuple[Browser, uuid.UUID, TaskMemberInvitation]:
    """Return the leader, the task and Amy's invitation as an annotator, sent ``sent_ago``."""
    leader, task_id = await create_task(client, db, name="CANARY-project")
    inviter = await user_id_of(db, "leader@example.com")
    invitation = await add_invitation(
        db, task_id, AMY, "annotator", inviter, token=CODE, sent_ago=sent_ago
    )
    return leader, task_id, invitation


async def _rows(leader: Browser, task_id: uuid.UUID) -> list[tuple[str, str]]:
    """Return the kind and status of every row below the project leader's."""
    items = (await overview(leader, task_id))["members"]["items"]
    return [(item["kind"], item["status"]) for item in items[1:]]


def _comparable(response: httpx.Response) -> tuple[dict[str, Any], dict[str, str]]:
    """Return what two answers may be told apart by: the body and the headers."""
    body = response.json()
    for changing in ("traceId", "timestamp"):
        del body[changing]
    headers = {k: v for k, v in response.headers.items() if k not in ("x-correlation-id", "date")}
    return body, headers


async def test_a_link_works_until_the_minute_before_seven_days(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S405] Scenario: 滿 7 天之前仍可接受."""
    leader, task_id, invitation = await _invited(client, account_db)
    amy = await sign_in(client, account_db, AMY)

    with clock_at(app, invitation.created_at + WEEK - MINUTE) as readings:
        response = await accept(amy, CODE)

    assert response.json()["data"] == ACCEPTED
    assert len(readings) == 2, "once to judge the link, once more under the lock"
    assert await _rows(leader, task_id) == [("membership", "active")]
    assert await outcomes(account_db) == {code_hash(CODE): "accepted"}


async def test_a_link_is_dead_and_shown_as_expired_at_exactly_seven_days(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 過期的連結不算接受邀請; expiring writes nothing."""
    leader, task_id, invitation = await _invited(client, account_db)
    amy = await sign_in(client, account_db, AMY)

    with clock_at(app, invitation.created_at + WEEK) as readings:
        response = await accept(amy, CODE)
        assert len(readings) == 1
        assert await _rows(leader, task_id) == [("invitation", "invitation_expired")]
        assert len(readings) == 2

    assert response.json()["data"] == LINK_INVALID
    assert await outcomes(account_db) == {}


async def test_the_seven_days_count_from_the_last_time_it_was_sent(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, _, invitation = await _invited(client, account_db, sent_ago=timedelta(days=30))
    resent_at = utc_now()
    invitation.resent_at = resent_at
    await account_db.commit()
    amy = await sign_in(client, account_db, AMY)

    with clock_at(app, resent_at + WEEK):
        late = await accept(amy, CODE)
    with clock_at(app, resent_at + WEEK - MINUTE):
        in_time = await accept(amy, CODE)

    assert late.json()["data"] == LINK_INVALID
    assert in_time.json()["data"] == ACCEPTED


async def test_adding_by_search_settles_an_expired_invitation(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S409] Scenario: 搜尋加入邀請已過期的人."""
    leader, task_id, _ = await _invited(client, account_db, sent_ago=timedelta(days=8))
    amy = await sign_in(client, account_db, AMY)
    body = {"userId": str(await user_id_of(account_db, AMY)), "taskRole": "annotator"}

    added = await json_request(leader, "POST", memberships_path(task_id), body)
    response = await accept(amy, CODE)

    assert added.status_code == 201, added.text
    assert await _rows(leader, task_id) == [("membership", "active")]
    assert response.json()["data"] == NOTHING_TO_SAY
    assert await outcomes(account_db) == {code_hash(CODE): "added_by_search"}


async def test_a_stranger_opening_a_working_link_neither_uses_it_up_nor_learns_anything(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S438] Scenario: 陌生人點有效的連結什麼都不說."""
    leader, task_id, _ = await _invited(client, account_db)
    ben = await sign_in(client, account_db, "ben@example.com")
    amy = await sign_in(client, account_db, AMY)

    stranger = await accept(ben, CODE)
    pending = await _rows(leader, task_id)
    hers = await accept(amy, CODE)
    again = await accept(amy, CODE)

    assert stranger.json()["data"] == NOTHING_TO_SAY
    assert pending == [("invitation", "invited")]
    assert hers.json()["data"] == ACCEPTED
    assert _comparable(again) == _comparable(stranger)
    assert await _rows(leader, task_id) == [("membership", "active")]


class _Links:
    """Amy's invitations, each to a task of its own; the name of one is also its code."""

    def __init__(self, client: httpx.AsyncClient, db: AsyncSession, amy: Browser) -> None:
        self.client, self.db, self.amy = client, db, amy

    async def invite(
        self, name: str, *, sent_ago: timedelta = timedelta(0)
    ) -> tuple[Browser, TaskMemberInvitation]:
        email = f"{name}@example.com"
        leader, task_id = await create_task(self.client, self.db, email)
        inviter = await user_id_of(self.db, email)
        return leader, await add_invitation(
            self.db, task_id, AMY, "annotator", inviter, token=name, sent_ago=sent_ago
        )

    async def join(self, name: str) -> tuple[Browser, uuid.UUID, uuid.UUID]:
        leader, invitation = await self.invite(name)
        task_id = invitation.task_id
        assert (await accept(self.amy, name)).json()["data"] == ACCEPTED
        rows = (await overview(leader, task_id))["members"]["items"]
        return leader, task_id, uuid.UUID(rows[1]["id"])

    async def replace(self, name: str) -> None:
        """Leave the rows that sending the invitation again leaves."""
        _, invitation = await self.invite(name)
        self.db.add(
            TaskMemberInvitationTrace(
                token_hash=code_hash(name),
                task_id=invitation.task_id,
                task_role="annotator",
                outcome="resent",
            )
        )
        invitation.token_hash, invitation.resent_at = code_hash("newer"), utc_now()
        await self.db.commit()

    async def take_back(self, name: str) -> None:
        leader, invitation = await self.invite(name)
        path = invitation_path(invitation.task_id, invitation.id)
        assert (await json_request(leader, "DELETE", path)).status_code == 204

    async def archive(self, name: str) -> None:
        leader, invitation = await self.invite(name)
        assert (await delete_task(leader, invitation.task_id)).status_code == 204

    async def disable(self, name: str) -> None:
        leader, task_id, member = await self.join(name)
        path = status_path(task_id, member)
        off = await json_request(leader, "PUT", path, {"status": "disabled"})
        assert off.status_code == 200, off.text

    async def leave(self, name: str) -> None:
        leader, task_id, member = await self.join(name)
        path = membership_path(task_id, member)
        assert (await json_request(leader, "DELETE", path)).status_code == 204

    async def counts(self) -> tuple[int | None, int | None]:
        await self.db.rollback()
        return (
            await self.db.scalar(select(func.count()).select_from(TaskMemberInvitation)),
            await self.db.scalar(select(func.count()).select_from(TaskMembership)),
        )


async def test_every_dead_link_answers_alike_unless_the_caller_holds_the_role(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 失效的連結只說失效 (all six), an archived task and a code known nowhere."""
    links = _Links(client, account_db, await sign_in(client, account_db, AMY))
    await links.invite("expired", sent_ago=timedelta(days=8))
    await links.replace("resent")
    await links.take_back("removed")
    await links.join("joined")
    await links.disable("disabled")
    await links.leave("left")
    await links.archive("archived")
    before, ended = await links.counts(), await outcomes(account_db)

    dead = ("expired", "resent", "removed", "left", "archived", "known nowhere")
    held = ("joined", "disabled")
    answers = {name: await accept(links.amy, name) for name in (*dead, *held)}

    assert await links.counts() == before
    assert await outcomes(account_db) == ended
    assert answers["expired"].json()["data"] == LINK_INVALID
    for name in dead:
        assert _comparable(answers[name]) == _comparable(answers["expired"]), name
    for name in held:
        assert answers[name].json()["data"] == NOTHING_TO_SAY, name
    assert ended == {
        code_hash("resent"): "resent",
        code_hash("removed"): "removed",
        **{code_hash(name): "accepted" for name in ("joined", "disabled", "left")},
    }


@pytest.mark.parametrize("why", ["expired", "archived"])
async def test_a_dead_link_answers_the_same_whoever_opens_it(
    client: httpx.AsyncClient, account_db: AsyncSession, why: str
) -> None:
    """Scenario: 用別的 Email 開失效的連結也是同一句."""
    leader, task_id, _ = await _invited(
        client, account_db, sent_ago=timedelta(days=8 if why == "expired" else 1)
    )
    if why == "archived":
        assert (await delete_task(leader, task_id)).status_code == 204
    ben = await sign_in(client, account_db, "ben@example.com")
    amy = await sign_in(client, account_db, AMY)

    his, hers = await accept(ben, CODE), await accept(amy, CODE)

    assert his.json()["data"] == LINK_INVALID
    assert _comparable(his) == _comparable(hers)
    for told in ("CANARY", str(task_id), AMY, "annotator", "leader"):
        assert told not in his.text


async def test_a_member_opening_a_dead_link_of_an_archived_task_is_told_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id, _ = await _invited(client, account_db)
    amy = await sign_in(client, account_db, AMY)
    assert (await accept(amy, CODE)).json()["data"] == ACCEPTED
    assert (await delete_task(leader, task_id)).status_code == 204

    assert (await accept(amy, CODE)).json()["data"] == NOTHING_TO_SAY


async def test_the_role_of_the_link_decides_not_any_role(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Someone in the task with another role still learns that this link is dead."""
    leader, task_id, _ = await _invited(client, account_db, sent_ago=timedelta(days=8))
    amy = await sign_in(client, account_db, AMY)
    body = {"userId": str(await user_id_of(account_db, AMY)), "taskRole": "reviewer"}
    added = await json_request(leader, "POST", memberships_path(task_id), body)
    assert added.status_code == 201, added.text

    assert (await accept(amy, CODE)).json()["data"] == LINK_INVALID
    assert await _rows(leader, task_id) == [
        ("invitation", "invitation_expired"),
        ("membership", "active"),
    ]


async def test_a_trace_names_neither_an_email_nor_a_person(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id, invitation = await _invited(client, account_db)
    path = invitation_path(task_id, invitation.id)
    assert (await json_request(leader, "DELETE", path)).status_code == 204

    await account_db.rollback()
    trace = await account_db.scalar(select(TaskMemberInvitationTrace))

    assert trace is not None
    stored = {c.name: getattr(trace, c.name) for c in trace.__table__.columns}
    assert stored == {
        "token_hash": code_hash(CODE),
        "task_id": task_id,
        "task_role": "annotator",
        "outcome": "removed",
    }
