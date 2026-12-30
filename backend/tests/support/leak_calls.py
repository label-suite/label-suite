"""How the leak scan calls every operation of the API (dataset-import design D8).

``test_dataset_leak_scan.py`` reads ``openapi.json`` and calls each operation as six kinds of
people on a task whose dataset is full of marked, protected content. An operation that is not
in ``CALLS`` fails the scan by its ``operationId``; that is on purpose.

To register a new endpoint (#1200 and later):

1. Add its ``operationId`` to ``CALLS``, where it may run: the calls go out in this order, so a
   write that needs a draft stands before ``createTaskPublication``, and whatever ends the task
   or the session stands last. A read stands anywhere: every ``GET`` goes out twice, before and
   after the writes.
2. Give it ``nothing`` when the path is all it needs, otherwise an ``async`` function that takes
   the ``Target`` and returns the keyword arguments of ``Browser.request`` (``json``,
   ``params``, ``files``, ``headers``). Make it a request that succeeds for a project leader: a
   refused one shows much less of what the endpoint can say.
3. A new path parameter gets a value in ``Target.path``; one operation that needs another value
   gets it in ``PATHS``.
4. An endpoint of a task goes into ``LEADER_DOES`` too, so that the scan notices when its call
   stops succeeding.
5. Add no exception to what the scan looks for. The ones there are belong to single operations
   and are decided in ``leak_scan``, each with a counter-example that is still caught: creating
   a task and changing its files write the protected half, the refused publication asks which
   answers are missing (spec 05-03 Q21), and ``getTaskDataset`` tells the name and size of the
   source files (spec 05-03-S68). Reading and saving the basic info of a draft also have to know
   which columns are public, and ``listAnnotationItems`` and ``createTaskPublication`` whether
   ``id`` is one.
"""

import re
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task
from tests.factories.accounts import PLAIN
from tests.support.agreement import sampling_body
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.lifecycle import RETRY, closure
from tests.support.publications import FIRST_ROUND, end_round
from tests.support.review_workspace import review_body, reviewed
from tests.support.task_create import form_parts, payload
from tests.support.task_create_dataset import canary_request, dataset_fields, dataset_parts
from tests.support.task_settings import guideline_fields, read_detail

__all__ = ["CALLS", "LEADER_DOES", "Operation", "Target", "operations", "unregistered"]


@dataclass(frozen=True)
class Target:
    """The task under test and what the calls need to know of it.

    Attributes:
        db: The test session.
        owner: The signed-in project leader who made the task; reads its current settings.
        task_id: The task.
        caller_email: The account the calls are sent as.
        roster: The membership of a reviewer who can be on the review roster.
        member: The membership of an annotator nobody needs.
        invitation: A pending invitation of the task.
        spare: An account without any part in the task.
        item: An item of the task, one of the caller's own when they have any.
        export: An export of the task.
        unit: The slot of a review unit of ``item``, or of nobody's when there is none.
    """

    db: AsyncSession
    owner: Browser
    task_id: uuid.UUID
    caller_email: str
    roster: uuid.UUID
    member: uuid.UUID
    invitation: uuid.UUID
    spare: uuid.UUID
    item: uuid.UUID
    export: uuid.UUID
    unit: uuid.UUID

    @property
    def path(self) -> dict[str, str]:
        """The value of every path parameter."""
        return {
            "taskId": str(self.task_id),
            "versionNo": "1",
            "group": "annotator",
            "index": "0",
            "invitationId": str(self.invitation),
            "membershipId": str(self.member),
            "userId": str(self.spare),
            "actingRole": "annotator",
            "datasetItemId": str(self.item),
            "exportId": str(self.export),
            "unitId": str(self.unit),
        }

    async def settings(self) -> dict[str, Any]:
        """Return the task's settings as stored now, with the current ``revision``."""
        return await read_detail(self.owner, self.task_id)


Request = dict[str, Any]
Build = Callable[[Target], Awaitable[Request]]


@dataclass(frozen=True)
class Operation:
    """One operation of ``openapi.json``."""

    id: str
    method: str
    path: str

    def url(self, target: Target) -> str:
        """Return the path with every parameter filled in; ``KeyError`` names a new one."""
        values = {**target.path, **PATHS.get(self.id, {})}
        return re.sub(r"\{(\w+)\}", lambda name: values[name.group(1)], self.path)


_AS_REVIEWER = {"actingRole": "reviewer"}
PATHS: Mapping[str, Mapping[str, str]] = {
    "getReviewWorkspace": _AS_REVIEWER,
    "listReviewWorkspaceUnits": _AS_REVIEWER,
    "getReviewWorkspaceUnit": _AS_REVIEWER,
    "updateReviewDraft": _AS_REVIEWER,
    "updateReviewSubmission": _AS_REVIEWER,
    "updateReviewArbitration": _AS_REVIEWER,
    "getReviewGuidelineFile": _AS_REVIEWER,
    "listReviewUnits": _AS_REVIEWER,
    "getReviewItem": _AS_REVIEWER,
    "getReviewSummary": _AS_REVIEWER,
    "listUnsubmittedItems": _AS_REVIEWER,
    "getNextReviewUnit": _AS_REVIEWER,
}
"""The path parameters single operations need another value of than ``Target.path`` has."""


def operations(document: Mapping[str, Any]) -> list[Operation]:
    """Return every operation of an OpenAPI document."""
    return [
        Operation(operation["operationId"], method.upper(), path)
        for path, methods in document["paths"].items()
        for method, operation in methods.items()
    ]


def unregistered(document: Mapping[str, Any], calls: Mapping[str, Build]) -> list[str]:
    """Return the operations of ``document`` that ``calls`` cannot call."""
    return sorted(each.id for each in operations(document) if each.id not in calls)


async def nothing(_target: Target) -> Request:
    """Send the path alone."""
    return {}


def _json(**body: Any) -> Build:
    async def build(_target: Target) -> Request:
        return {"json": body}

    return build


def _query(**params: str | int) -> Build:
    async def build(_target: Target) -> Request:
        return {"params": params}

    return build


_CHOICES = ("name", "categories", "inputType", "outputTypes")
_KEPT = ("revision", *_CHOICES, "fieldRoles", "listTitle", "threadFields")


async def _basic_info(target: Target) -> Request:
    stored = await target.settings()
    kept = {key: stored[key] for key in _KEPT}
    return {"json": {**kept, "name": "Renamed by the scan", "acknowledgeResets": False}}


async def _basic_info_impact(target: Target) -> Request:
    stored = await target.settings()
    return {"json": {key: stored[key] for key in _KEPT}}


async def _dataset(target: Target) -> Request:
    """Replace the dataset by a marked file, with the basic info as stored."""
    stored = await target.settings()
    files, roles = canary_request()
    kept = {key: stored[key] for key in _CHOICES}
    fields = {
        **kept,
        "fieldRoles": roles,
        "listTitle": None,
        "threadFields": None,
        "rowSource": [],
        "dataset": {"keptSources": [], **dataset_fields(files)},
        "acknowledgeResets": True,
    }
    return {
        "files": form_parts(fields, dataset_parts(files)),
        "headers": {"X-Expected-Revision": stored["revision"]},
    }


async def _dataset_impact(target: Target) -> Request:
    stored = await target.settings()
    kept = {key: stored[key] for key in (*_CHOICES, "revision", "fieldRoles")}
    change = {"keptSources": [], "newFileCount": 1, "newRecordCount": 3, "newByteSize": 4096}
    rest: Request = {"listTitle": None, "threadFields": None, "rowSource": [], "dataset": change}
    return {"json": {**kept, **rest}}


async def _label_config(target: Target) -> Request:
    stored = await target.settings()
    config = stored["config"]
    config["outputs"][0]["config"]["label_options"][0]["name"] = "renamed"
    return {
        "json": {
            "revision": stored["revision"],
            "config": config,
            "configFileName": "labels.json",
        }
    }


async def _sampling(target: Target) -> Request:
    return {"json": sampling_body(await target.settings(), samplingValue=2)}


async def _guideline(target: Target) -> Request:
    fields = guideline_fields(await target.settings(), annotatorGuidelineText="Read it all.")
    return {"files": form_parts(fields)}


async def _roster(target: Target) -> Request:
    revision = (await target.settings())["revision"]
    chosen = [{"membershipId": str(target.roster), "arbiter": False}]
    return {"json": {"revision": revision, "reviewers": chosen}}


async def _membership(target: Target) -> Request:
    return {"json": {"userId": str(target.spare), "taskRole": "reviewer"}}


async def _publication(_target: Target) -> Request:
    return {"json": dict(FIRST_ROUND), "headers": {"Idempotency-Key": str(uuid.uuid4())}}


async def _retry(target: Target) -> Request:
    """End the round the publication started as failed; without one the call is refused."""
    await target.db.commit()
    status = await target.db.scalar(select(Task.status).where(Task.id == target.task_id))
    if status == "dry_run_in_progress":
        await end_round(target.db, target.task_id, iaa_status="failed")
    return {"json": dict(RETRY)}


async def _create(_target: Target) -> Request:
    files, roles = canary_request()
    body = payload(fieldRoles=roles, samplingValue=1, dataset=dataset_fields(files))
    return {
        "files": form_parts(body, dataset_parts(files)),
        "headers": {"Idempotency-Key": str(uuid.uuid4())},
    }


async def _sign_in(target: Target) -> Request:
    return {"json": {"email": target.caller_email, "password": PLAIN}}


async def _answer(_target: Target) -> Request:
    """Answer the item with a revision nobody has, so that a stranger is refused."""
    output = {"value": {"paths": [["CANARY"]]}, "bypassed": False, "bypassReason": ""}
    return {
        "params": {"runType": "dry_run"},
        "json": {
            "revision": f"{uuid.UUID(int=1317).hex}:-:0",
            "startedAt": "2026-12-24T01:00:00.000Z",
            "leadTimeMs": 1000,
            "outputs": [{"outputType": "single_label", **output}],
        },
    }


GUIDELINE = uuid.UUID(int=1280)
"""A guideline version nobody has, for somebody without a round to look at."""


async def _guideline_file(target: Target) -> Request:
    return {"params": {"runType": "dry_run", "guidelineId": str(GUIDELINE)}}


async def _confirmation(target: Target) -> Request:
    return {"json": {"runType": "dry_run", "guidelineId": str(GUIDELINE)}}


async def _review_frame(target: Target) -> Request:
    return {"params": {"runType": "dry_run", "datasetItemId": str(target.item)}}


async def _decisions(_target: Target) -> Request:
    """Save a decision with a revision nobody has."""
    decided = {"outputType": "single_label", "decision": "bypass", "reason": "CANARY"}
    return {
        "params": {"runType": "dry_run"},
        "json": {
            "revision": "none",
            "decisions": [decided | {"edited": False, "answerMark": "a" * 64}],
        },
    }


async def _review(_target: Target) -> Request:
    """Send a review of an answer nobody submitted, so that nobody's review is written."""
    sent = reviewed(chosen="modify", reason="CANARY")
    return {"params": {"runType": "dry_run"}, "json": review_body([sent])}


async def _ruling(_target: Target) -> Request:
    """Rule on an item no unit has, so that nobody's ruling is written."""
    sent = ruled(item_key="CANARY", reason="CANARY")
    return {"params": {"runType": "dry_run"}, "json": arbitration_body([sent])}


_token = _json(token="not-a-token")  # noqa: S106 - a made-up link value
_google = _json(code="not-a-code", state="not-a-state")

CALLS: Mapping[str, Build] = {
    # Reads.
    "getHealth": nothing,
    "getAuthOptions": nothing,
    "getCurrentSession": nothing,
    "getCurrentProfile": nothing,
    "getCurrentProfileAvatar": _query(v=1),
    "getNotificationPreferences": nothing,
    "getGoogleAuthorization": nothing,
    "getDashboardEntryAccess": nothing,
    "getTaskRoleSummary": nothing,
    "getTaskListAccess": nothing,
    "getTaskOutputTypeCatalog": nothing,
    "listTasks": _query(limit=100),
    "getTaskCreationOptions": nothing,
    "getTask": nothing,
    "getTaskOverview": nothing,
    "getTaskDatasetLineage": nothing,
    "getTaskDataset": nothing,
    "getTaskLabelPreview": nothing,
    "getTaskSettingsDetail": nothing,
    "getTaskSettingsOptions": nothing,
    "getTaskGuidelineAttachment": nothing,
    "getTaskExportFile": nothing,
    "getTaskReviewRoster": nothing,
    "getTaskMemberOverview": nothing,
    "getTaskMemberSearch": _query(keyword="example", taskRole="annotator"),
    "getTaskMembershipImpact": nothing,
    "listAnnotationTasks": _query(limit=100),
    "getAnnotationTask": _query(runType="dry_run"),
    "listAnnotationItems": _query(runType="dry_run", search="Pending", timeZone="Asia/Taipei"),
    "getAnnotationWorkspace": _query(runType="dry_run"),
    "listAnnotationWorkspaceItems": _query(runType="dry_run"),
    "getAnnotationWorkspaceItem": _query(runType="dry_run"),
    "getAnnotationGuidelineFile": _guideline_file,
    "getReviewWorkspace": _review_frame,
    "listReviewWorkspaceUnits": _query(runType="dry_run"),
    "getReviewWorkspaceUnit": _query(runType="dry_run"),
    "getReviewGuidelineFile": _guideline_file,
    "listReviewUnits": _query(runType="dry_run", search="Pending", timeZone="Asia/Taipei"),
    "getReviewItem": _query(runType="dry_run"),
    "getReviewSummary": _query(runType="dry_run"),
    "listUnsubmittedItems": _query(runType="dry_run", limit=100),
    "getNextReviewUnit": _query(runType="dry_run"),
    "getRoleMatrix": nothing,
    "listRoleMatrixChanges": nothing,
    "listUsers": nothing,
    "getUser": nothing,
    "listAccountChanges": nothing,
    # Writes on the draft task, then its publication.
    "createTask": _create,
    "createTaskBasicInfoImpact": _basic_info_impact,
    "updateTaskBasicInfo": _basic_info,
    "updateTaskLabelConfig": _label_config,
    "createTaskDatasetImpact": _dataset_impact,
    "updateTaskDataset": _dataset,
    "updateTaskSampling": _sampling,
    "updateTaskGuideline": _guideline,
    "updateTaskReviewRoster": _roster,
    "createTaskMembership": _membership,
    "updateTaskMembershipStatus": _json(status="disabled"),
    "deleteTaskMembership": nothing,
    "createTaskMemberInvitation": _json(email="invited@example.com", taskRole="annotator"),
    # Refused with 409: the scan runs without a mail service, like the invitation above.
    "createTaskMemberInvitationMail": nothing,
    "deleteTaskMemberInvitation": nothing,
    "createTaskInvitationAcceptance": _token,
    "createTaskPublication": _publication,
    "createTaskIaaRetry": _retry,
    # An annotator's answer, once there is something to answer.
    "updateAnnotationDraft": _answer,
    "updateAnnotationSubmission": _answer,
    "updateAnnotationGuidelineConfirmation": _confirmation,
    # A reviewer's decisions, once somebody has submitted something.
    "updateReviewDraft": _decisions,
    "updateReviewSubmission": _review,
    "updateReviewArbitration": _ruling,
    # Accounts and settings of the platform.
    "updateRoleMatrix": _json(version=1, cells=[]),
    "createUser": _json(email="made@example.com", name="Made", role="user"),
    "updateUser": _json(email="spare2@example.com", name="Spare", role="user"),
    "updateAccountStatus": _json(status="inactive"),
    "createPasswordSetupMail": _json(),
    "deleteUser": nothing,
    "updateCurrentProfile": _json(name="Scanned", contactInfo=""),
    "updateCurrentProfileAvatar": nothing,
    "updateNotificationPreferences": _json(events=[]),
    "createEmailChange": _json(newEmail="moved@example.com", currentPassword=PLAIN),
    "createEmailChangeResend": _json(),
    "createEmailChangeVerification": _token,
    "createGoogleLinkAuthorization": _json(currentPassword=PLAIN),
    "createGoogleLink": _google,
    "createGoogleLinkChangeAuthorization": _json(currentPassword=PLAIN),
    "createGoogleLinkChange": _google,
    "createGoogleSession": _google,
    "createRegistration": _json(email="new@example.com", name="New", password=PLAIN),
    "createRegistrationVerification": _token,
    "createPasswordResetRequest": _json(email="nobody@example.com"),
    "createPasswordLinkCheck": _token,
    "createPasswordLinkRedemption": _json(**{"token": "not-a-token", "password": PLAIN}),
    # What ends the task or the session.
    "deleteTask": nothing,
    # After it, so that it is refused for a task with a round: this one is a draft again.
    "createTaskCycleClosure": _json(**closure()),
    "updateCurrentPassword": _json(currentPassword="wrong", newPassword=PLAIN),
    "createSessionRefresh": _json(),
    "createSession": _sign_in,
    "deleteCurrentSession": nothing,
}
"""How to call each operation, in the order the calls go out."""

LEADER_DOES = frozenset(
    {
        "listTasks",
        "getTask",
        "getTaskOverview",
        "getTaskDatasetLineage",
        "getTaskDataset",
        "getTaskLabelPreview",
        "getTaskSettingsDetail",
        "getTaskSettingsOptions",
        "getTaskGuidelineAttachment",
        "getTaskExportFile",
        "getTaskReviewRoster",
        "getTaskMemberOverview",
        "getTaskMemberSearch",
        "getTaskMembershipImpact",
        "listAnnotationTasks",
        "createTask",
        "createTaskBasicInfoImpact",
        "createTaskDatasetImpact",
        "updateTaskBasicInfo",
        "updateTaskDataset",
        "updateTaskLabelConfig",
        "updateTaskSampling",
        "updateTaskGuideline",
        "updateTaskReviewRoster",
        "createTaskMembership",
        "updateTaskMembershipStatus",
        "deleteTaskMembership",
        "deleteTaskMemberInvitation",
        "createTaskPublication",
        "createTaskIaaRetry",
        "createTaskCycleClosure",
        "deleteTask",
    }
)
"""The operations of a task that must succeed for a project leader, or the scan shows nothing."""
