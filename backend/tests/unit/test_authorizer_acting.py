"""Unit tests for ``require_acting_permission`` (annotation-list-shell system-design §作用角色).

Each acting role is checked against its own key and nothing else. An operation that declares
when its resource can be seen says "not found" before it says "forbidden".
"""

import uuid
from collections.abc import AsyncIterator, Mapping
from typing import Any, cast

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, get_current_principal
from app.core.authz import AccessGrant
from app.core.authz_acting import require_acting_permission
from app.core.db import get_db
from app.core.errors import NotFoundError, register_exception_handlers
from app.core.i18n import MessageCatalog
from app.core.permissions import PermissionKey, TaskRole
from tests.support.authz import (
    FakePermissionMatrixProvider,
    FakeTaskMembershipReader,
    PassingCondition,
    RefusingCondition,
)

DB = cast(AsyncSession, object())
TASK_T = uuid.UUID("66666666-6666-4666-8666-666666666666")
CALLER = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user")
KEYS: Mapping[TaskRole, PermissionKey] = {
    "annotator": PermissionKey.ANNOTATION_ANNOTATE,
    "reviewer": PermissionKey.ANNOTATION_REVIEW,
}
ANNOTATE, REVIEW = (str(key) for key in KEYS.values())
PATH = "/tasks/{taskId}/acting-roles/{actingRole}/work"

type Condition = PassingCondition | RefusingCondition


class World:
    """An app with one operation behind the dependency, and what it asked."""

    def __init__(self, *roles: TaskRole, visible: Condition | None = None, path: str = PATH):
        self.matrix = FakePermissionMatrixProvider()
        self.members = FakeTaskMembershipReader()
        self.members.grant(TASK_T, CALLER.user_id, *roles)
        self.visible = visible or PassingCondition("task_state")
        self.grants: list[AccessGrant] = []
        self.app = FastAPI()
        self.app.state.message_catalog = MessageCatalog.load()
        self.app.state.permission_matrix_provider = self.matrix
        self.app.state.task_membership_reader = self.members
        register_exception_handlers(self.app)

        async def fake_db() -> AsyncIterator[Any]:
            yield DB

        async def caller() -> Principal:
            return CALLER

        self.app.dependency_overrides[get_db] = fake_db
        self.app.dependency_overrides[get_current_principal] = caller
        required = require_acting_permission(
            KEYS, task_id_param="taskId", acting_role_param="actingRole", visible=self.visible
        )

        @self.app.get(path)
        async def work(grant: AccessGrant = Depends(required)) -> dict[str, bool]:  # noqa: B008
            self.grants.append(grant)
            return {"granted": True}

    async def get(self, role: str, task_id: object = TASK_T) -> httpx.Response:
        transport = httpx.ASGITransport(app=self.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            return await client.get(f"/tasks/{task_id}/acting-roles/{role}/work")


async def test_each_acting_role_uses_its_own_key() -> None:
    """Scenario: 每種作用角色用自己的權限鍵."""
    world = World("annotator", "reviewer")
    world.matrix.set("task", "annotator", ANNOTATE, False)

    assert (await world.get("annotator")).status_code == 403
    assert (await world.get("reviewer")).status_code == 200

    [grant] = world.grants
    assert (grant.key, grant.acting_role) == (PermissionKey.ANNOTATION_REVIEW, "reviewer")
    assert grant.effective_roles == frozenset({"reviewer"})
    assert grant.task_roles == frozenset({"annotator", "reviewer"})
    assert world.matrix.calls == [
        ("task", ANNOTATE, frozenset({"annotator"})),
        ("task", REVIEW, frozenset({"reviewer"})),
    ]


@pytest.mark.parametrize("role", ["project_leader", "owner", "Annotator", ""])
async def test_a_role_without_a_key_is_not_found_and_reads_no_matrix(role: str) -> None:
    """Scenario: 不在對照裡的角色."""
    world = World("project_leader", "annotator", "reviewer")

    response = await world.get(role)

    assert response.status_code == 404
    assert world.matrix.calls == []
    assert world.visible.calls == []


@pytest.mark.parametrize(
    ("held", "task_id"), [("reviewer", TASK_T), ("annotator", uuid.uuid4()), ("annotator", "x")]
)
async def test_a_role_the_caller_does_not_hold_there_is_not_found(
    held: TaskRole, task_id: object
) -> None:
    world = World(held)

    response = await world.get("annotator", task_id)

    assert (response.status_code, response.json()["code"]) == (404, "NOT_FOUND")
    assert world.matrix.calls == []


@pytest.mark.parametrize("cell_is_on", [False, True])
async def test_what_cannot_be_seen_is_not_found_whatever_the_cell_says(cell_is_on: bool) -> None:
    """Scenario: 權限關掉而且看不到 and 權限開著但看不到: the same response."""
    hidden = RefusingCondition("task_state", NotFoundError)
    world = World("annotator", visible=hidden)
    world.matrix.set("task", "annotator", ANNOTATE, cell_is_on)

    response = await world.get("annotator")

    assert (response.status_code, response.json()["code"]) == (404, "NOT_FOUND")
    [context] = hidden.calls
    assert (context.task_id, context.acting_role) == (TASK_T, "annotator")
    assert context.effective_roles == frozenset({"annotator"})
    assert context.key == PermissionKey.ANNOTATION_ANNOTATE


async def test_what_can_be_seen_is_forbidden_when_the_cell_is_off() -> None:
    """Scenario: 權限關掉而且看不到 (the published task)."""
    world = World("annotator")
    world.matrix.set("task", "annotator", ANNOTATE, False)

    response = await world.get("annotator")

    assert (response.status_code, response.json()["code"]) == (403, "PERMISSION_DENIED")
    assert len(world.visible.calls) == 1


@pytest.mark.parametrize("cell_is_on", [False, True])
async def test_a_fault_of_the_condition_is_not_a_refusal(cell_is_on: bool) -> None:
    def broken() -> Any:
        return RuntimeError("the read failed")

    world = World("annotator", visible=RefusingCondition("task_state", broken))
    world.matrix.set("task", "annotator", ANNOTATE, cell_is_on)

    with pytest.raises(RuntimeError, match="the read failed"):
        await world.get("annotator")


def test_no_role_at_all_fails_when_the_route_is_declared() -> None:
    with pytest.raises(ValueError, match="acting role"):
        require_acting_permission(
            {},
            task_id_param="taskId",
            acting_role_param="actingRole",
            visible=PassingCondition("task_state"),
        )


async def test_later_changes_of_the_mapping_open_nothing() -> None:
    keys = dict(KEYS)
    required = require_acting_permission(
        keys,
        task_id_param="taskId",
        acting_role_param="actingRole",
        visible=PassingCondition("task_state"),
    )
    keys["project_leader"] = PermissionKey.TASK_DETAIL_EDIT
    world = World("project_leader")

    @world.app.get("/later/{taskId}/{actingRole}")
    async def later(grant: AccessGrant = Depends(required)) -> dict[str, bool]:  # noqa: B008
        return {"granted": grant is not None}

    transport = httpx.ASGITransport(app=world.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        assert (await client.get(f"/later/{TASK_T}/project_leader")).status_code == 404


async def test_a_wrong_wiring_is_a_fault() -> None:
    with pytest.raises(RuntimeError, match="actingRole"):
        await World("annotator", path="/tasks/{taskId}/acting-roles/{role}/work").get("annotator")

    unwired = World("annotator")
    unwired.app.state.task_membership_reader = None
    with pytest.raises(RuntimeError, match="task_membership_reader"):
        await unwired.get("annotator")
