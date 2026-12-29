"""Who the leak scan calls the API as, on what, and in which order.

``test_dataset_leak_scan.py`` prepares a ``Scene`` through the real endpoint; ``call_everything``
sends every operation of ``leak_calls.CALLS`` to it as one ``Person``.
"""

import io
import json
import os
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.permissions import TaskRole
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage
from app.modules.dataset.stored_files import SOURCE_NAMESPACE
from app.modules.task.export_files import ExportFileStore
from app.modules.task.models import (
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
)
from app.modules.task.work_states import RunType
from tests.factories.accounts import add_user
from tests.factories.datasets import CANARIES, SourceFile, source_file, stored_items
from tests.factories.tasks import add_membership
from tests.support.annotation_list import member_of
from tests.support.browser import Browser
from tests.support.history import add_slot_on
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import Scan, marked_file
from tests.support.publications import ReadyTask, add_team
from tests.support.review_units import give_unit
from tests.support.task_create import PDF, FilePart
from tests.support.task_create_dataset import send_dataset
from tests.support.task_exports import ExportOwner, add_export
from tests.support.task_list import user_id_of
from tests.support.task_members import add_invitation

__all__ = [
    "CONFIRMING",
    "DOCUMENT",
    "PAGES_OF_ANNOTATORS",
    "PEOPLE",
    "REVIEWS",
    "owe",
    "review",
    "review_refused",
    "with_reviewer",
    "PREFILLED",
    "ROLES",
    "Person",
    "Scene",
    "WRITES_OF_ANNOTATORS",
    "annotate",
    "call_everything",
    "leave_an_orphan",
    "marked_task",
    "plain_task",
    "read_list",
    "read_pages",
    "read_guideline",
    "shape_of",
    "target_of",
    "with_prefill",
    "write_once_reviewed",
]

DOCUMENT: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "openapi.json").read_text(encoding="utf-8")
)
"""The exported contract: the operations to call are read from it."""


_ATTACHMENT: FilePart = ("annotatorAttachments", "guide.pdf", PDF)
_UNUSED = [CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")]
ROLES = {"text": "input", **dict.fromkeys(_UNUSED, "unused")}
"""The roles of a marked file's columns: the text is shown, the protected ones are not used."""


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


PREFILLED = "mood"
"""A public column the answers of a marked task may start with."""


THREAD_FIELDS = {"column": "text", "text": "said", "speaker": None, "turnId": "no", "replyTo": None}
"""The dialogue settings of a task of ``as_dialogue``."""


def as_dialogue(file: SourceFile) -> SourceFile:
    """Return the file with each text as a dialogue, whose turns hold a member nobody points at."""
    records = [
        {**record, "text": [{"no": "a", "said": record["text"], "CANARY-member": "CANARY-said"}]}
        for record in json.loads(file.content)
    ]
    return replace(file, content=json.dumps(records).encode())


def with_prefill(file: SourceFile) -> SourceFile:
    """Return the file with the column ``PREFILLED``, which has a value in every record."""
    records = [{**record, PREFILLED: "positive"} for record in json.loads(file.content)]
    public = (*file.classification.public, PREFILLED)
    return replace(
        file,
        content=json.dumps(records).encode(),
        classification=replace(file.classification, public=public),
    )


async def marked_task(
    owner: Browser,
    db: AsyncSession,
    missing: Sequence[int] = (),
    *,
    talks: bool = False,
    prefilled: bool = False,
) -> ReadyTask:
    """Create a task with its dataset, two annotators and a spare one, and a review roster."""
    file = as_dialogue(marked_file(5, missing)) if talks else marked_file(5, missing)
    created = await send_dataset(
        owner,
        [with_prefill(file) if prefilled else file],
        fieldRoles={**ROLES, PREFILLED: "output"} if prefilled else ROLES,
        threadFields=THREAD_FIELDS if talks else None,
        attachments=[_ATTACHMENT],
    )
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    team, roster = await add_team(db, task_id, annotators=3, reviewers=1, arbiters=1)
    return ReadyTask(task_id, owner, team, roster)


async def plain_task(owner: Browser, db: AsyncSession, *, talks: bool = False) -> ReadyTask:
    """Create a task like a marked one with a prefill, but with public columns only."""
    file = with_prefill(source_file([{"text": "a"}, {"text": "b"}], public=["text"]))
    file = as_dialogue(file) if talks else file
    created = await send_dataset(
        owner,
        [file],
        fieldRoles={"text": "input", PREFILLED: "output"},
        threadFields=THREAD_FIELDS if talks else None,
        attachments=[_ATTACHMENT],
    )
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    team, roster = await add_team(db, task_id, annotators=3, reviewers=1, arbiters=1)
    return ReadyTask(task_id, owner, team, roster)


def shape_of(value: Any) -> Any:
    """Return the keys of a body at every depth, without its values."""
    if isinstance(value, dict):
        return {name: shape_of(child) for name, child in value.items()}
    return [shape_of(child) for child in value[:1]] if isinstance(value, list) else None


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


NO_UNIT = uuid.UUID(int=1228)
"""A review unit nobody has."""


async def _a_unit(db: AsyncSession, task_id: uuid.UUID, item: uuid.UUID) -> uuid.UUID:
    """Return a unit of the item, or ``NO_UNIT`` while nobody has submitted it."""
    unit = AnnotationReviewUnit
    found = await db.scalar(
        select(unit.assignment_id)
        .where(unit.task_id == task_id, unit.dataset_item_id == item)
        .order_by(unit.assignment_id)
        .limit(1)
    )
    return found or NO_UNIT


async def target_of(
    db: AsyncSession,
    task: ReadyTask,
    caller_email: str,
    owner_email: str = "owner@example.com",
    *,
    files: ExportFileStore | None = None,
) -> Target:
    """Return what the calls need to know of ``task``, with rows of its own to change.

    With ``files`` the export of the task has a file there; otherwise it is never finished.
    """
    owner_id = await user_id_of(db, owner_email)
    pending = await add_invitation(
        db, task.id, f"{uuid.uuid4().hex}@example.com", "annotator", owner_id
    )
    spare = await add_user(db, email=f"{uuid.uuid4().hex}@example.com")
    item = await _an_item(db, task.id, await user_id_of(db, caller_email))
    return Target(
        db=db,
        owner=task.leader,
        task_id=task.id,
        caller_email=caller_email,
        roster=task.reviewers[0],
        member=task.annotators[2],
        invitation=pending.id,
        spare=spare.id,
        item=item,
        export=await add_export(db, ExportOwner(task.id, owner_id), files),
        unit=await _a_unit(db, task.id, item),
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


PAGES_OF_ANNOTATORS = {
    "listAnnotationTasks",
    "getAnnotationTask",
    "listAnnotationItems",
    "getAnnotationWorkspace",
    "listAnnotationWorkspaceItems",
    "getAnnotationWorkspaceItem",
}
"""What an assigned annotator reads."""
WRITES_OF_ANNOTATORS = ("updateAnnotationDraft", "updateAnnotationSubmission")

CONFIRMING = "updateAnnotationGuidelineConfirmation"
"""What they send once they have read the instructions."""


async def read_pages(scan: Scan, target: Target, run_type: RunType = "dry_run") -> dict[str, Any]:
    """Read every page of an assigned annotator and return what each has told."""
    pages = [each for each in operations(DOCUMENT) if each.id in PAGES_OF_ANNOTATORS]
    told = {}
    for page in pages:
        request = _in_stage(await CALLS[page.id](target), run_type)
        told[page.id] = json.loads(await scan.call(page, target, request))["data"]
    return told


def _in_stage(request: dict[str, Any], run_type: RunType) -> dict[str, Any]:
    """Return a request that names a stage for this one."""
    if "runType" in request.get("params", {}):
        request["params"] = request["params"] | {"runType": run_type}
    return request


async def annotate(
    scan: Scan, target: Target, told: dict[str, Any], run_type: RunType = "dry_run"
) -> None:
    """Save and submit the item with the revision and a label the reads have told."""
    [output_type] = told["getAnnotationWorkspace"]["outputTypes"]
    answer = {"paths": [[output_type["settings"]["label_options"][0]["name"]]]}
    revision = told["getAnnotationWorkspaceItem"]["answer"]["revision"]
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    for name in WRITES_OF_ANNOTATORS:
        request = _in_stage(await CALLS[name](target), run_type)
        request["json"]["revision"] = revision
        request["json"]["outputs"][0]["value"] = answer
        told[name] = json.loads(await scan.call(known[name], target, request))["data"]
        revision = told[name]["revision"]


async def write_once_reviewed(
    scan: Scan, target: Target, told: dict[str, Any], run_type: RunType = "dry_run"
) -> list[str]:
    """Send something else for the item both ways; return the code of each answer."""
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    [output_type] = told["getAnnotationWorkspace"]["outputTypes"]
    codes: list[str] = []
    for name in WRITES_OF_ANNOTATORS:
        request = _in_stage(await CALLS[name](target), run_type)
        request["json"]["revision"] = told["getAnnotationWorkspaceItem"]["answer"]["revision"]
        other = output_type["settings"]["label_options"][1]["name"]
        request["json"]["outputs"][0]["value"] = {"paths": [[other]]}
        codes.append(json.loads(await scan.call(known[name], target, request))["code"])
    return codes


async def read_guideline(scan: Scan, target: Target, told: dict[str, Any]) -> None:
    """Open the file of the instructions and confirm having read them; both have to succeed."""
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    pinned = told["getAnnotationWorkspace"]["guidelineId"]
    opened = {"params": {"runType": "dry_run", "guidelineId": pinned}}
    file = await scan.call(known["getAnnotationGuidelineFile"], target, opened)
    assert file.encode() == PDF
    assert told["getAnnotationWorkspace"]["guidelineConfirmationRequired"] is True
    read = {"json": {"runType": "dry_run", "guidelineId": pinned}}
    told[CONFIRMING] = json.loads(await scan.call(known[CONFIRMING], target, read))["data"]


REVIEWS = (
    "getReviewWorkspace",
    "listReviewWorkspaceUnits",
    "getReviewWorkspaceUnit",
    "updateReviewDraft",
    "getReviewGuidelineFile",
    "listReviewUnits",
    "getReviewItem",
)
"""What a reviewer reads and does, in the order it is asked for here."""


async def with_reviewer(db: AsyncSession, target: Target, email: str) -> Target:
    """Put the account on the roster and give it the unit of the target's item."""
    assert target.unit != NO_UNIT
    member = await member_of(db, target.task_id, email, "reviewer")
    db.add(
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


async def read_list(scan: Scan, target: Target, **params: str) -> dict[str, Any]:
    """Read the reviewer's list and the item on its own; both have to agree on the answers.

    Without ``params`` the list is searched, with them it is asked for with these instead.
    """
    known = {operation.id: operation for operation in operations(DOCUMENT)}
    told: dict[str, Any] = {}
    for name in REVIEWS[-2:]:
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


def leave_an_orphan(root: Path) -> None:
    """Store a marked file no batch refers to, and age every stored file by a day and an hour."""
    batch = UploadStorage(root).begin(UploadScope(SOURCE_NAMESPACE, uuid.uuid4().hex))
    anything = UploadPolicy(4096, {".json": "application/json"}, lambda _stream, _type: True)
    batch.stage(io.BytesIO(marked_file().content), marked_file().name, anything)
    batch.publish()
    moment = (utc_now() - timedelta(hours=25)).timestamp()
    namespace = root / SOURCE_NAMESPACE
    for path in (*sorted(namespace.rglob("*"), reverse=True), namespace):
        os.utime(path, (moment, moment))
