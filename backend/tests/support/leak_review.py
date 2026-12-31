"""What a reviewer reads and does in the leak scan, beside ``leak_scene`` (#1228, #1478).

Every request goes through the real routes, and the scan looks for the canaries of the files in
all that is said (Hard Rule 6).
"""

import json
import uuid
from dataclasses import replace
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember, TaskRun
from app.modules.task.work_states import RunType
from tests.factories.tasks import add_membership
from tests.support.annotation_list import member_of
from tests.support.arbitration import arbitration_body, ruled
from tests.support.exceptions import resolution_body
from tests.support.history import add_slot_on
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import Scan
from tests.support.leak_scene import DOCUMENT, NO_UNIT
from tests.support.review_units import give_unit
from tests.support.review_workspace import review_body
from tests.support.task_create import PDF
from tests.support.task_list import user_id_of

__all__ = [
    "REVIEWS",
    "owe",
    "read_list",
    "resolve_all",
    "review",
    "review_refused",
    "rule",
    "rule_as_leader",
    "send",
    "with_arbiter",
    "with_reviewer",
]

REVIEWS = (
    "getReviewWorkspace",
    "listReviewWorkspaceUnits",
    "getReviewWorkspaceUnit",
    "updateReviewDraft",
    "updateReviewSubmission",
    "getReviewGuidelineFile",
    "getReviewSummary",
    "listUnsubmittedItems",
    "getNextReviewUnit",
    "listReviewUnits",
    "getReviewItem",
)
"""What a reviewer reads and does, in the order it is asked for here."""


async def with_arbiter(db: AsyncSession, target: Target, email: str) -> None:
    """Put the account on the roster as an arbiter who has no unit."""
    member = await member_of(db, target.task_id, email, "reviewer")
    await db.merge(
        TaskReviewerRosterMember(
            task_id=target.task_id,
            reviewer_membership_id=member,
            can_arbitrate=True,
            sort_order=10,
        )
    )
    await db.commit()


async def with_reviewer(db: AsyncSession, target: Target, email: str) -> Target:
    """Put the account on the roster and give it the unit of the target's item."""
    assert target.unit != NO_UNIT
    member = await member_of(db, target.task_id, email, "reviewer")
    await db.merge(
        TaskReviewerRosterMember(
            task_id=target.task_id,
            reviewer_membership_id=member,
            can_arbitrate=False,
            sort_order=9,
        )
    )
    await give_unit(db, target.unit, member)
    return target


async def owe(db: AsyncSession, target: Target, email: str) -> None:
    """Give the account a slot of the target's item to annotate itself."""
    user_id = await user_id_of(db, email)
    member = await add_membership(
        db, task_id=target.task_id, user_id=user_id, task_role="annotator"
    )
    await add_slot_on(db, target.unit, member.id)


async def review(scan: Scan, target: Target) -> dict[str, Any]:
    """Read everything of the unit, decide on it and read it again; return what was told last.

    Every request has to succeed, so that the scan sees what each operation can say.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    told: dict[str, Any] = {}

    async def ask(name: str, request: dict[str, Any]) -> None:
        text = await scan.call(known[name], target, request)
        told[name] = text if name == "getReviewGuidelineFile" else json.loads(text)["data"]

    for name in REVIEWS[:3]:
        await ask(name, await CALLS[name](target))
    unit = told["getReviewWorkspaceUnit"]
    request = await CALLS["updateReviewDraft"](target)
    [decision] = request["json"]["decisions"]
    decision |= {"answerMark": unit["answer"]["outputs"][0]["answerMark"], "reason": "Made up."}
    decision["outputType"] = unit["answer"]["outputs"][0]["outputType"]
    request["json"]["revision"] = unit["draft"]["revision"]
    await ask("updateReviewDraft", request)
    await ask("getReviewWorkspaceUnit", await CALLS["getReviewWorkspaceUnit"](target))
    version = told["getReviewWorkspace"]["guidelineId"]
    opened = {"params": {"runType": "dry_run", "guidelineId": version}}
    await ask("getReviewGuidelineFile", opened)
    told |= await read_list(scan, target)
    assert told.pop("getReviewGuidelineFile").encode() == PDF
    assert len(told["getReviewWorkspaceUnit"]["draft"]["decisions"]) == 1
    return told


async def send(
    scan: Scan, target: Target, *, settled: bool, run_type: RunType = "dry_run"
) -> dict[str, Any]:
    """Send a review through the real route and open the unit again; return what both told.

    Args:
        scan: The scan of the unit's reviewer.
        target: The unit.
        settled: Whether everything is accepted; otherwise the unit is left in dispute.
        run_type: The stage of the unit.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    opened = {"params": {"runType": run_type}}
    read, sent = known["getReviewWorkspaceUnit"], known["updateReviewSubmission"]
    unit = json.loads(await scan.call(read, target, opened))["data"]
    decided = {"decision": "accept" if settled else "bypass", "reason": "Made up."}
    kept = ("outputType", "value", "bypassed", "bypassReason")
    outputs = [{name: each[name] for name in kept} | decided for each in unit["answer"]["outputs"]]
    body = review_body(outputs, unit["answer"]["revision"], unit["reviewRevision"])
    told = json.loads(await scan.call(sent, target, opened | {"json": body}))["data"]
    assert told["state"] == ("finalized" if settled else "disputed")
    again = json.loads(await scan.call(read, target, opened))["data"]
    return {"updateReviewSubmission": told, "getReviewWorkspaceUnit": again}


async def rule(
    scan: Scan, target: Target, choice: str, run_type: RunType = "dry_run"
) -> dict[str, Any]:
    """Rule on a unit in dispute as its arbiter, send it once more and open the unit again.

    Returns:
        What the unit told before, what the ruling told and what the unit tells now.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    opened = {"params": {"runType": run_type}}
    read, sends = known["getReviewWorkspaceUnit"], known["updateReviewArbitration"]
    before = json.loads(await scan.call(read, target, opened))["data"]
    items = [
        ruled(each["outputType"], each["itemKey"], choice, reason="Made up.")
        for each in before["arbitration"]["items"]
    ]
    body = arbitration_body(items, before["reviewRevision"])
    first, again = [
        json.loads(await scan.call(sends, target, opened | {"json": body}))["data"]
        for _ in range(2)
    ]
    assert first == again
    after = json.loads(await scan.call(read, target, opened))["data"]
    assert first["state"] == after["state"]
    return {"before": before, "ruling": first, "after": after}


async def rule_as_leader(scan: Scan, target: Target, choice: str) -> dict[str, Any]:
    """Rule on a unit nobody can arbitrate as its project leader, and send it once more.

    A third time it is sent with another reason, which is refused because somebody has ruled.

    Returns:
        What the list, the unit and the pool told before, what the ruling told and how the third one
        was refused, and what the list and the pool tell now.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}

    async def ask(name: str, **more: Any) -> dict[str, Any]:
        told = await scan.call(known[name], target, {"params": {"runType": "dry_run"}} | more)
        answer: dict[str, Any] = json.loads(told)
        return answer

    async def lists() -> list[Any]:
        return [(await ask(name))["data"] for name in ("listLeaderRulings", "listFinalExceptions")]

    before, unit = await lists(), (await ask("getLeaderRuling"))["data"]
    items = [
        ruled(each["outputType"], each["itemKey"], choice, reason="Made up.")
        for each in unit["arbitration"]["items"]
    ]
    body = arbitration_body(items, unit["reviewRevision"])
    first, again = [(await ask("updateLeaderRuling", json=body))["data"] for _ in range(2)]
    assert first == again
    late = arbitration_body([each | {"reason": "Another."} for each in items])
    refused = await ask("updateLeaderRuling", json=late)
    assert refused["code"] == "ARBITRATION_ALREADY_RULED"
    assert (await ask("getLeaderRuling"))["code"] == "NOT_FOUND"
    after = await lists()
    left = len(items) if choice == "neither" else 0
    assert [each["total"] for each in (*before, *after)] == [1, 0, 0, left]
    return {"before": before, "unit": unit, "ruling": first, "refused": refused, "after": after}


async def resolve_all(scan: Scan, target: Target, action: str) -> dict[str, Any]:
    """Resolve everything that is left of a run as its project leader, each item sent twice.

    A third time it is sent with another reason, which is refused because the item is resolved.

    Returns:
        What the frame and the list told first, then of each item what it told and how it went.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}

    async def ask(name: str, item: str | None = None, **more: Any) -> dict[str, Any]:
        at = target if item is None else replace(target, unit=uuid.UUID(item))
        told = await scan.call(known[name], at, {"params": {"runType": "dry_run"}} | more)
        answer: dict[str, Any] = json.loads(told)
        return answer

    frame = await ask("getExceptionWorkspace")
    listed = await ask("listExceptionItems")
    each = []
    for row in listed["data"]["items"]:
        item = row["exceptionId"]
        read = (await ask("getExceptionItem", item))["data"]
        body = resolution_body(action, read["resolutionRevision"], reason="Made up.")
        first, again = [
            (await ask("updateExceptionResolution", item, json=body))["data"] for _ in range(2)
        ]
        assert first == again
        late = await ask("updateExceptionResolution", item, json=body | {"reason": "Another."})
        assert late["code"] == "EXCEPTION_ALREADY_RESOLVED"
        each.append([read, first, late])
    assert each and each[-1][1]["pendingCount"] == 0
    return {"frame": frame["data"], "list": listed["data"], "items": each}


async def read_list(scan: Scan, target: Target, **params: str) -> dict[str, Any]:
    """Read the reviewer's list with what is above it, and the item on its own.

    The list and the item have to agree on the answers.

    Without ``params`` the list is searched, with them it is asked for with these instead.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    told: dict[str, Any] = {}
    for name in REVIEWS[-5:]:
        request = await CALLS[name](target)
        if params and name == "listReviewUnits":
            request["params"] = {"runType": "dry_run"} | params
        told[name] = json.loads(await scan.call(known[name], target, request))["data"]
    [row] = told["listReviewUnits"]["items"]
    assert told["getReviewItem"]["statistics"] == row["review"]["statistics"]
    return told


async def review_refused(scan: Scan, target: Target) -> dict[str, int]:
    """Send every operation as somebody who owes his own annotation; return each status."""
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    run = await scan.db.scalar(
        select(TaskRun).where(TaskRun.task_id == target.task_id, TaskRun.run_type == "dry_run")
    )
    assert run is not None
    version = str(run.guideline_version_id)
    await scan.db.commit()
    for name in REVIEWS:
        request = await CALLS[name](target)
        if name == "getReviewGuidelineFile":
            request["params"]["guidelineId"] = version
        await scan.call(known[name], target, request)
    return dict(scan.statuses)
