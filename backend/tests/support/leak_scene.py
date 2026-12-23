"""Who the leak scan calls the API as, on what, and in which order.

``test_dataset_leak_scan.py`` prepares a ``Scene`` through the real endpoint; ``call_everything``
sends every operation of ``leak_calls.CALLS`` to it as one ``Person``.
"""

import json
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import Task, TaskAnnotationAssignment, TaskMembership
from tests.factories.accounts import add_user
from tests.factories.datasets import stored_items
from tests.support.browser import Browser
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import Scan
from tests.support.publications import ReadyTask
from tests.support.task_list import user_id_of
from tests.support.task_members import add_invitation

__all__ = ["DOCUMENT", "PEOPLE", "Person", "Scene", "call_everything", "target_of"]

DOCUMENT: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "openapi.json").read_text(encoding="utf-8")
)
"""The exported contract: the operations to call are read from it."""


@dataclass(frozen=True)
class Scene:
    """Two tasks with marked datasets, made by ``owner`` through the real endpoint."""

    owner: Browser
    ready: ReadyTask
    short: ReadyTask


@dataclass(frozen=True)
class Person:
    """A kind of caller: the roles in both tasks and the system role."""

    roles: tuple[TaskRole, ...] = ()
    system: str = "user"

    @property
    def leads(self) -> bool:
        """Whether the person leads both tasks."""
        return "project_leader" in self.roles


PEOPLE = {
    "leader": Person(("project_leader",)),
    "leader who annotates": Person(("project_leader", "annotator")),
    "reviewer": Person(("reviewer",)),
    "annotator": Person(("annotator",)),
    "nobody": Person(),
    "super admin": Person(system="super_admin"),
}
"""Every kind of caller the scan is run as."""


async def _an_item(db: AsyncSession, task_id: uuid.UUID, user_id: uuid.UUID) -> uuid.UUID:
    """Return an item assigned to the caller, or else the first one of the task's dataset."""
    slot, member = TaskAnnotationAssignment, TaskMembership
    own = await db.scalar(
        select(slot.dataset_item_id)
        .join(member, member.id == slot.assignee_membership_id)
        .where(member.task_id == task_id, member.user_id == user_id)
        .limit(1)
    )
    if own is not None:
        return own
    version = (await db.get_one(Task, task_id, populate_existing=True)).dataset_version_id
    assert version is not None
    return (await stored_items(db, version))[0].item_id


async def target_of(
    db: AsyncSession, task: ReadyTask, caller_email: str, owner_email: str = "owner@example.com"
) -> Target:
    """Return what the calls need to know of ``task``, with rows of its own to change."""
    owner_id = await user_id_of(db, owner_email)
    pending = await add_invitation(
        db, task.id, f"{uuid.uuid4().hex}@example.com", "annotator", owner_id
    )
    spare = await add_user(db, email=f"{uuid.uuid4().hex}@example.com")
    return Target(
        db=db,
        owner=task.leader,
        task_id=task.id,
        caller_email=caller_email,
        roster=task.reviewers[0],
        member=task.annotators[2],
        invitation=pending.id,
        spare=spare.id,
        item=await _an_item(db, task.id, await user_id_of(db, caller_email)),
    )


async def call_everything(scan: Scan, ready: Target, short: Target) -> str:
    """Call every operation, the writes also with a body they refuse.

    Returns:
        The body answered to the publication of ``short``, whose test data lacks answers.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    ordered = [known[name] for name in CALLS]
    reads = [operation for operation in ordered if operation.method == "GET"]
    writes = [operation for operation in ordered if operation.method != "GET"]
    last = next(i for i, each in enumerate(writes) if each.id == "deleteTask")

    for target in (ready, short):
        for operation in reads:
            await scan.call(operation, target, await CALLS[operation.id](target))
    for operation in writes[:last]:
        request = await CALLS[operation.id](ready)
        await scan.call(operation, ready, request)
        if request:
            await scan.call(operation, ready, {"json": {"unexpected": "field"}})
    refused = await scan.call(
        known["createTaskPublication"], short, await CALLS["createTaskPublication"](short)
    )
    for operation in reads:
        await scan.call(operation, ready, await CALLS[operation.id](ready))
    # Only a draft can be deleted, and ``ready`` has published a round by now.
    await scan.call(known["deleteTask"], short, {})
    for operation in writes[last:]:
        await scan.call(operation, ready, await CALLS[operation.id](ready))
    return refused
