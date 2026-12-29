"""One answer of the member overview is one moment (spec task-members "讀取期間成員被改動";
member-list-sorting D3).

The change is committed on another connection once the list was read and before anything else is:
without a snapshot the names, the loads and the review assignments would be from after it.
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.browser import Browser
from tests.support.invitations import accept
from tests.support.pause import read_during
from tests.support.profile import set_user
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    json_request,
    membership_path,
    overview,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

AFTER_THE_LIST = "LEFT OUTER JOIN task_reviewer_roster_member"
"""What only the statement after the one that reads the list holds."""
CODE, INVITED = "invite-code-1373", "newcomer@example.com"


@dataclass(frozen=True)
class Scene:
    """A task with the leader, the reviewers Ann and Zoe, and a reviewer's invitation."""

    task_id: uuid.UUID
    leader: Browser
    newcomer: Browser
    zoe: TaskMembership
    db: AsyncSession


async def _rename(scene: Scene) -> None:
    await set_user(scene.db, scene.zoe.user_id, name="Aaron")


async def _remove(scene: Scene) -> None:
    path = membership_path(scene.task_id, scene.zoe.id)
    assert (await json_request(scene.leader, "DELETE", path)).status_code == 204


async def _accept(scene: Scene) -> None:
    assert (await accept(scene.newcomer, CODE)).json()["data"]["accepted"] is True


CHANGES: dict[str, tuple[Callable[[Scene], Awaitable[None]], list[str], list[str]]] = {
    "renamed": (_rename, ["Aaron", "Ann", INVITED], ["Aaron", "Ann"]),
    "removed": (_remove, ["Ann", INVITED], ["Ann"]),
    "accepted": (_accept, ["Ann", "Newcomer", "Zoe"], ["Ann", "Newcomer", "Zoe"]),
}
"""The change, and the names of the list and of the review assignments after it."""


def _list(data: dict[str, Any]) -> list[str]:
    """Return the names after the leader, in order, checked against the total."""
    rows = data["members"]["items"]
    assert data["members"]["total"] == len(rows)
    return [row["name"] or row["email"] for row in rows[1:]]


def _reviewers(data: dict[str, Any]) -> list[str]:
    return sorted(row["name"] for row in data["reviewAssignments"]["reviewers"])


@pytest.mark.parametrize("change", CHANGES)
async def test_a_change_during_the_reading_is_not_half_seen(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, change: str
) -> None:
    """Scenario: 讀取期間成員被改動."""
    db = account_db
    leader, task_id = await create_task(client, db)
    await add_member(db, task_id, "Ann", "reviewer", plain=None)
    zoe = await add_member(db, task_id, "Zoe", "reviewer", plain=None)
    inviter = await user_id_of(db, "leader@example.com")
    await add_invitation(db, task_id, INVITED, "reviewer", inviter, token=CODE)
    newcomer = await sign_in(client, db, INVITED)
    await set_user(db, await user_id_of(db, INVITED), name="Newcomer")
    scene = Scene(task_id, leader, newcomer, zoe, db)
    usual = await overview(leader, task_id, sort="name.asc")
    do, names, reviewers = CHANGES[change]

    during = await read_during(
        app.state.engine.sync_engine,
        AFTER_THE_LIST,
        overview(leader, task_id, sort="name.asc"),
        lambda: do(scene),
    )
    afterwards = await overview(leader, task_id, sort="name.asc")

    assert (_list(usual), _reviewers(usual)) == (["Ann", INVITED, "Zoe"], ["Ann", "Zoe"])
    assert during == usual
    assert (_list(afterwards), _reviewers(afterwards)) == (names, reviewers)
