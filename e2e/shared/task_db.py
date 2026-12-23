"""Arrange task state for the e2e journeys directly in this run's database.

The endpoint that creates a task exists, but it always makes the signed-in account the
creator, stamps the current time and adds no other member. The task list journeys need to
choose the creator, the update time, the archive state and the members, so they still write
their tasks the way the backend's own test factory does
(``backend/tests/factories/tasks.py``): through the ORM, a task with its first
configuration and guideline versions in one transaction, then the memberships. The
guideline version is empty, as when step four of task creation is left empty, unless
``--reviewer-guideline`` puts text in the reviewers' half for an answer-isolation journey;
the task samples one record per round with data isolation on and no forced guideline. Nothing here
issues a sign-in cookie; every journey still signs in through the real sign-in page. The
data is made up and holds no ground-truth answer (Hard Rule 6).

A journey that needs a permission cell closed does that through the real role settings
page; only a missing row (spec 03-01 「那一格缺列」), which no API can produce, is written
here, together with the way to put the row back. Likewise a task-role cell outside the PRD
ceiling stored on (spec 06-02 §讀回的矩陣不合法時, S80) can only be made by writing the
database, since the role settings API refuses it; ``set-task-cell`` writes one task-role
cell either way and is how such a journey puts the cell back off. ``set-member`` changes
one account's membership of a task while a journey has the task open (task-detail-overview
design D11): no member-management page exists yet to do it through. ``set-status`` moves a
task out of draft (task-settings-edit design D16): no transition endpoint exists yet, so it
writes only ``task.status`` and ``updated_at``, the way the backend's own tests store a
status. ``add-invitation`` writes pending invitations and prints their link codes
(task-members-settings design D19): only for a journey where an already signed-in invitee
opens the link, or one that needs many rows in the member list, so no mail has to be sent
for them. Like the backend, it stores only each code's hash.

``add-dataset`` gives a task a dataset through the application's real import: the same
service that creating a task with a dataset uses reads, splits, stores and seals made-up
records, and the sealed version is bound to the task. A task made by ``add`` has none.
Trial rounds are published and closed through the real API; ``finish-round`` and
``set-pool`` write only what nothing can do yet (trial-rounds design D9): ending the latest
round with its IAA status, until reviews can be finalized (#781), and a pool the settings
API refuses to leave empty, which ``set-pool --use-up`` makes by putting every item that is
left into the latest round's list (dataset-import design D7), as a sealed dataset's total
can no longer be changed. The IAA values ``finish-round`` stores, one per output type of the
cycle's configuration, are made-up numbers. ``submit-work`` and ``exclude-work`` write only
slots of the run the task is on now (task-lifecycle system-design, test data): the first few
as submitted (or, with ``--status draft``, saved) with a made-up answer, optionally only one
member's and at a given time, and every one not submitted as excluded. ``move-items`` and
``exclude-items`` do that to named items of one member (annotation-workspace-open task 8.1): no
page reassigns or excludes a single item yet.

Run from ``backend/`` with ``uv run python <this file> <command> ...`` and the run's
``SQLITE_PATH`` in the environment. The file has to lie under ``e2e/test-results/``; with
any other file, or with ``DATABASE_URL`` set, the script ends with an error before it loads
any database code (task-lifecycle spec e2e-testing). Output is one JSON document on
standard output.
"""

import argparse
import asyncio
import hashlib
import io
import json
import logging
import os
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path


def _refuse_other_databases() -> None:
    """End the script unless the environment names a SQLite file of an e2e run.

    Raises:
        SystemExit: ``DATABASE_URL`` is set, or ``SQLITE_PATH`` is missing or not under
            ``e2e/test-results/`` once links and ``..`` are resolved.
    """
    run_directory = Path(__file__).resolve().parent.parent / "test-results"
    problem = None
    if "DATABASE_URL" in os.environ:
        problem = "DATABASE_URL is set"
    elif not os.environ.get("SQLITE_PATH"):
        problem = "SQLITE_PATH is not set"
    elif run_directory not in Path(os.environ["SQLITE_PATH"]).expanduser().resolve().parents:
        problem = "SQLITE_PATH is somewhere else"
    if problem is not None:
        raise SystemExit(f"task_db.py writes only a SQLite file under {run_directory}: {problem}.")


# Before the imports below, so a refused run loads neither the backend nor a database driver.
_refuse_other_databases()

from pydantic import SecretStr
from sqlalchemy import ColumnElement, and_, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.audit import AuditActor, AuditEvent
from app.core.config import SECRET_MIN_LENGTH, DatabaseSettings, load_settings
from app.core.dataset_digest_key import KEY_FILE_NAME
from app.core.db import create_engine
from app.core.email_identity import normalize_email
from app.core.permissions import PERMISSION_REGISTRY
from app.core.stored_secret import StoredSecretSpec, resolve_stored_secret
from app.core.tokens import hash_token, new_opaque_token
from app.core.upload_storage import UploadStorage
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission
from app.modules.dataset.classification import ColumnNeeds, FileClassification, FileReview
from app.modules.dataset.import_plan import FilePlan, ImportPlan, UploadedFile
from app.modules.dataset.service import DatasetImportService
from app.modules.dataset.service.importing import ImportContext
from app.modules.dataset.service.source import version_item_ids
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_POLICY
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMemberInvitation,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskTrialIaaResult,
    TaskTrialRound,
)

_STATUSES = [
    "draft",
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
]
_TASK_ROLES = ["project_leader", "reviewer", "annotator"]
# The database CHECK's values (backend/app/modules/task/models/memberships.py).
_MEMBERSHIP_STATUSES = ["active", "invited", "disabled", "removed"]
_TASK_KEYS = sorted(key for key, spec in PERMISSION_REGISTRY.items() if spec.layer == "task")
_IAA_STATUSES = ["pending", "failed", "computed", "uncomputable"]
_MADE_UP_IAA = 0.8231
_EMPTY_GUIDELINE: dict[str, object] = {
    "annotator_guideline_text": "",
    "annotator_guideline_assets": [],
    "reviewer_guideline_text": "",
    "reviewer_guideline_assets": [],
}


def _digest(value: dict[str, object]) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode("utf-8")).hexdigest()


async def _user_id(db: AsyncSession, email: str) -> uuid.UUID:
    found = await db.scalar(select(User.id).where(User.email == normalize_email(email)))
    if found is None:
        raise SystemExit(f"no account with that Email: {email}")
    return found


def _member(spec: str) -> tuple[str, str, str]:
    """Reads ``email:role`` or ``email:role:removed`` into its three parts."""
    parts = spec.split(":")
    if len(parts) not in (2, 3) or parts[1] not in _TASK_ROLES:
        raise SystemExit(f"a member is email:role[:removed], role one of {_TASK_ROLES}: {spec}")
    status = "removed" if len(parts) == 3 and parts[2] == "removed" else "active"
    return parts[0], parts[1], status


async def _add_one(db: AsyncSession, args: argparse.Namespace, name: str) -> uuid.UUID:
    """Add one task with its first configuration and guideline versions and its members."""
    creator = await _user_id(db, args.creator)
    payload: dict[str, object] = {"input_type": "single", "outputs": args.outputs.split(",")}
    task_id = uuid.uuid4()
    version_id = uuid.uuid4()
    guideline_id = uuid.uuid4()
    updated = None if args.updated_at is None else datetime.fromisoformat(args.updated_at)
    db.add(
        Task(
            id=task_id,
            created_by_user_id=creator,
            current_config_version_id=version_id,
            current_guideline_version_id=guideline_id,
            sampling_value=1,
            isolation_enabled=True,
            force_guideline=False,
            name=name,
            status=args.status,
            archived_at=datetime.now(UTC) if args.archived else None,
            archived_by_user_id=creator if args.archived else None,
            **({} if updated is None else {"updated_at": updated}),
        )
    )
    await db.flush()
    db.add(
        TaskConfigVersion(
            id=version_id,
            task_id=task_id,
            version_no=1,
            config_payload=payload,
            content_digest=_digest(payload),
        )
    )
    db.add(
        TaskGuidelineVersion(
            id=guideline_id,
            task_id=task_id,
            version_no=1,
            annotator_guideline_text="",
            annotator_guideline_assets=[],
            reviewer_guideline_text=args.reviewer_guideline,
            reviewer_guideline_assets=[],
            content_digest=_digest(
                {**_EMPTY_GUIDELINE, "reviewer_guideline_text": args.reviewer_guideline}
            ),
        )
    )
    for spec in args.member:
        email, role, status = _member(spec)
        db.add(
            TaskMembership(
                id=uuid.uuid4(),
                task_id=task_id,
                user_id=await _user_id(db, email),
                task_role=role,
                membership_status=status,
            )
        )
    await db.commit()
    return task_id


async def _add(db: AsyncSession, args: argparse.Namespace) -> object:
    """Add ``--count`` tasks; with more than one, each name ends with its number."""
    names = (
        [args.name]
        if args.count == 1
        else [f"{args.name} {n:02d}" for n in range(1, args.count + 1)]
    )
    return [{"id": str(await _add_one(db, args, name)), "name": name} for name in names]


def _made_up_file(rows: int, marked: bool = False) -> tuple[UploadedFile, ImportPlan]:
    """Return ``rows`` made-up records and the declarations that import them.

    With ``marked``, every record also has a protected column and an answer column, each with a
    mark of its own (``PROTMARK-n``, ``ANSWERMARK-n``) and the public text a third (``PUBMARK-n``),
    so a journey can tell whether any of them reaches a screen it must not.
    """
    if marked:
        records: list[dict[str, str]] = [
            {
                "text": f"PUBMARK-{n} 第 {n} 句範例文字",
                "pii_note": f"PROTMARK-{n}",
                "answer_gold": f"ANSWERMARK-{n}",
            }
            for n in range(1, rows + 1)
        ]
        classification = FileClassification(("text",), ("answer_gold",), (), ("pii_note",))
    else:
        records = [{"text": f"第 {n} 句範例文字"} for n in range(1, rows + 1)]
        classification = FileClassification(("text",), (), (), ())
    content = json.dumps(records).encode()
    file = UploadedFile(
        "made-up.json", io.BytesIO(content), len(content), hashlib.sha256(content).hexdigest()
    )
    review = FileReview("deidentified_before_upload", "The content is made up.")
    plan = ImportPlan((), (FilePlan(classification, review, None),), ColumnNeeds())
    return file, plan


async def _add_dataset(db: AsyncSession, args: argparse.Namespace) -> object:
    """Import ``--rows`` made-up records for a task through the real import and bind the version.

    The import seals the version in the same transaction, as creating a task does, so the
    task ends up with a sealed dataset and its public and protected halves where the
    application puts them.
    """
    if args.rows < 1:
        raise SystemExit("add-dataset needs --rows of at least 1")
    task = await _task(db, args.task)
    if task.dataset_version_id is not None:
        raise SystemExit(f"task already has a dataset: {args.task}")
    # The backend's own defaults for the storage root and the Lite-tier key file, read
    # without the full settings, which would ask for a CORS origin this helper never uses.
    configured = os.environ.get("DATASET_DIGEST_KEY")
    key = resolve_stored_secret(
        load_settings(DatabaseSettings),
        StoredSecretSpec(
            variable="DATASET_DIGEST_KEY",
            file_name=KEY_FILE_NAME,
            min_length=SECRET_MIN_LENGTH,
            configured=SecretStr(configured) if configured else None,
            logger=logging.getLogger(__name__),
        ),
    )
    storage = UploadStorage(Path(os.environ.get("UPLOAD_STORAGE_ROOT", "./data/uploads")))
    service = DatasetImportService(storage, key, GUIDELINE_ATTACHMENT_POLICY)
    file, plan = _made_up_file(args.rows, args.marked)
    creator = await db.get_one(User, task.created_by_user_id)
    actor = AuditActor.user(creator.id, creator.role)
    context = ImportContext(creator.id, actor, task.id, datetime.now(UTC))
    dataset_id = uuid.uuid4()
    with await service.prepare([file], plan) as prepared:
        stored = await service.store(prepared, [], dataset_id)
        sealed = await service.write(db, prepared, stored, dataset_id, context)
        task.dataset_version_id = sealed.version_id
        await db.commit()
        stored.retain()
    return {"id": args.task, "versionId": str(sealed.version_id), "items": sealed.item_count}


async def _show(db: AsyncSession, args: argparse.Namespace) -> object:
    """Read one task back: its status and whether it is archived."""
    task = await db.get(Task, uuid.UUID(args.id))
    if task is None:
        raise SystemExit(f"no task with that id: {args.id}")
    return {"id": str(task.id), "status": task.status, "archived": task.archived_at is not None}


def _cell_filter(args: argparse.Namespace) -> list[ColumnElement[bool]]:
    return [
        AdminRolePermission.role_type == "system",
        AdminRolePermission.role_key == args.role,
        AdminRolePermission.permission_key == args.key,
    ]


async def _drop_cell(db: AsyncSession, args: argparse.Namespace) -> object:
    """Remove one system-role cell's row: the matrix then has no such row."""
    await db.execute(delete(AdminRolePermission).where(*_cell_filter(args)))
    await db.commit()
    return {"dropped": f"{args.role} {args.key}"}


async def _restore_cell(db: AsyncSession, args: argparse.Namespace) -> object:
    """Put one system-role cell back open, adding its row when it is missing."""
    found = await db.scalar(select(AdminRolePermission).where(*_cell_filter(args)))
    if found is None:
        db.add(
            AdminRolePermission(
                role_type="system", role_key=args.role, permission_key=args.key, allowed=True
            )
        )
    else:
        await db.execute(
            update(AdminRolePermission).where(*_cell_filter(args)).values(allowed=True)
        )
    await db.commit()
    return {"restored": f"{args.role} {args.key}"}


async def _set_task_cell(db: AsyncSession, args: argparse.Namespace) -> object:
    """Write one task-role cell's stored value directly, bypassing the save rules."""
    allowed = args.allowed == "true"
    result = await db.execute(
        update(AdminRolePermission)
        .where(
            AdminRolePermission.role_type == "task",
            AdminRolePermission.role_key == args.role,
            AdminRolePermission.permission_key == args.key,
        )
        .values(allowed=allowed)
    )
    if getattr(result, "rowcount", 0) != 1:
        raise SystemExit(f"no stored task cell to write: {args.role} {args.key}")
    await db.commit()
    return {"set": f"{args.role} {args.key}", "allowed": allowed}


async def _set_member(db: AsyncSession, args: argparse.Namespace) -> object:
    """Make ``--role`` the account's one task role in the task, with ``--status``.

    Every other role the account still holds in the task is marked removed, so the
    account ends with exactly the role asked for, unless ``--keep-other-roles`` leaves
    them as they are, for a person who holds two roles. ``--drop`` instead deletes every
    membership row of the account in the task, as if it had never taken part.
    """
    task_id = uuid.UUID(args.task)
    if await db.get(Task, task_id) is None:
        raise SystemExit(f"no task with that id: {args.task}")
    user_id = await _user_id(db, args.email)
    mine = [TaskMembership.task_id == task_id, TaskMembership.user_id == user_id]
    if args.drop:
        await db.execute(delete(TaskMembership).where(*mine))
        await db.commit()
        return {"dropped": args.email}
    if args.role is None or args.status is None:
        raise SystemExit("set-member needs --role and --status, or --drop")
    held = await db.scalars(
        select(TaskMembership).where(*mine, TaskMembership.membership_status != "removed")
    )
    kept: TaskMembership | None = None
    for row in held:
        if row.task_role == args.role:
            kept = row
        elif not args.keep_other_roles:
            row.membership_status = "removed"
    if kept is None:
        db.add(
            TaskMembership(
                id=uuid.uuid4(),
                task_id=task_id,
                user_id=user_id,
                task_role=args.role,
                membership_status=args.status,
            )
        )
    else:
        kept.membership_status = args.status
    await db.commit()
    return {"member": args.email, "role": args.role, "status": args.status}


async def _add_members(db: AsyncSession, args: argparse.Namespace) -> object:
    """Add every ``--member`` to the task in one run, for a journey that needs a whole team."""
    task = await _task(db, args.task)
    for spec in args.member:
        email, role, status = _member(spec)
        db.add(
            TaskMembership(
                id=uuid.uuid4(),
                task_id=task.id,
                user_id=await _user_id(db, email),
                task_role=role,
                membership_status=status,
            )
        )
    await db.commit()
    return {"id": args.task, "members": len(args.member)}


async def _isolation_records(db: AsyncSession, args: argparse.Namespace) -> object:
    """Read the task's isolation change records, oldest first."""
    rows = await db.scalars(
        select(AuditEvent)
        .where(
            AuditEvent.task_id == uuid.UUID(args.task),
            AuditEvent.action == "task.isolation_changed",
        )
        .order_by(AuditEvent.id)
    )
    return [
        {
            "before": row.payload_summary["changes"]["isolation_enabled"]["from"],
            "after": row.payload_summary["changes"]["isolation_enabled"]["to"],
            "reason": row.payload_summary["details"]["reason_code"],
        }
        for row in rows
    ]


async def _set_status(db: AsyncSession, args: argparse.Namespace) -> object:
    """Store ``--status`` on the task, touching only ``status`` and ``updated_at``."""
    result = await db.execute(
        update(Task)
        .where(Task.id == uuid.UUID(args.task))
        .values(status=args.status, updated_at=datetime.now(UTC))
    )
    if getattr(result, "rowcount", 0) != 1:
        raise SystemExit(f"no task with that id: {args.task}")
    await db.commit()
    return {"id": args.task, "status": args.status}


async def _task(db: AsyncSession, task_id: str) -> Task:
    task = await db.get(Task, uuid.UUID(task_id))
    if task is None:
        raise SystemExit(f"no task with that id: {task_id}")
    return task


def _iaa_values(args: argparse.Namespace, outputs: list[str]) -> dict[str, float | None]:
    """Return what each output type gets; ``None`` is one that could not be computed.

    ``--value`` names the output types that have a value, and the others then have none;
    without it ``computed`` gives every one the same made-up number.
    """
    if args.iaa != "computed":
        if args.value:
            raise SystemExit("--value goes with --iaa computed only")
        return dict.fromkeys(outputs)
    if not args.value:
        return dict.fromkeys(outputs, _MADE_UP_IAA)
    named = {key: float(number) for key, _, number in (each.partition("=") for each in args.value)}
    unknown = sorted(set(named) - set(outputs))
    if unknown:
        raise SystemExit(f"not an output type of the round: {unknown}; it has {outputs}")
    return {key: named.get(key) for key in outputs}


async def _finish_round(db: AsyncSession, args: argparse.Namespace) -> object:
    """End the current cycle's latest round and leave the task waiting for confirmation.

    A round that already ended gets the new IAA status instead, so one journey can go
    through every status without a task for each.
    """
    task = await _task(db, args.task)
    latest = await db.scalar(
        select(TaskTrialRound)
        .where(TaskTrialRound.task_run_cycle_id == task.current_run_cycle_id)
        .order_by(TaskTrialRound.round_no.desc())
        .limit(1)
    )
    if latest is None:
        raise SystemExit(f"no round in task: {args.task}")
    cycle = await db.get_one(TaskRunCycle, latest.task_run_cycle_id)
    config = await db.get_one(TaskConfigVersion, cycle.config_version_id)
    values = _iaa_values(args, config.config_payload["outputs"])
    now = datetime.now(UTC)
    computed = args.iaa in ("computed", "uncomputable")
    latest.completed_at = latest.completed_at or now
    await db.execute(
        delete(TaskTrialIaaResult).where(TaskTrialIaaResult.trial_round_id == latest.id)
    )
    latest.iaa_computation_status = "done" if computed else args.iaa
    if computed:
        entries = [
            {
                "output_key": key,
                "status": "uncomputable" if value is None else "computed",
                "value": value,
                "uncomputable_reason": "stand_in" if value is None else None,
                "algorithm_version": "stand-in/1",
            }
            for key, value in values.items()
        ]
        db.add(
            TaskTrialIaaResult(
                trial_round_id=latest.id,
                result_schema_version=1,
                algorithm_version="stand-in/1",
                input_digest="0" * 64,
                result_payload={"per_output": entries},
                computed_at=now,
            )
        )
    task.status = "waiting_iaa_confirmation"
    task.updated_at = now
    await db.commit()
    return {"id": args.task, "round": latest.round_no, "iaa": args.iaa}


async def _open_slots(db: AsyncSession, task: Task) -> list[TaskAnnotationAssignment]:
    """Return the slots of the run the task is on now that nobody submitted or excluded.

    That run is the cycle's official run once it started, and its latest round's dry run
    before that. The slots come in the order of the list, then by slot number.
    """
    run_id = await db.scalar(
        select(TaskRun.id)
        .outerjoin(TaskTrialRound, TaskTrialRound.id == TaskRun.trial_round_id)
        .where(TaskRun.task_run_cycle_id == task.current_run_cycle_id)
        .order_by((TaskRun.run_type == "official_run").desc(), TaskTrialRound.round_no.desc())
        .limit(1)
    )
    if run_id is None:
        raise SystemExit(f"no run in task: {task.id}")
    slot = TaskAnnotationAssignment
    submitted = select(AnnotationRecord.assignment_id).where(
        AnnotationRecord.run_id == run_id, AnnotationRecord.status == "submitted"
    )
    rows = await db.scalars(
        select(slot)
        .join(
            TaskRunItem,
            and_(
                TaskRunItem.task_run_id == slot.task_run_id,
                TaskRunItem.dataset_item_id == slot.dataset_item_id,
            ),
        )
        .where(
            slot.task_run_id == run_id,
            slot.id.not_in(submitted),
            slot.id.not_in(select(TaskAnnotationExclusion.assignment_id)),
        )
        .order_by(TaskRunItem.list_position, slot.slot_no)
    )
    return list(rows)


async def _membership_of(db: AsyncSession, task: Task, email: str) -> uuid.UUID:
    """Return the id of the active membership the account with ``email`` holds in the task."""
    user_id = await _user_id(db, email)
    membership_id = await db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task.id,
            TaskMembership.user_id == user_id,
            TaskMembership.membership_status == "active",
        )
    )
    if membership_id is None:
        raise SystemExit(f"no active member in task: {email}")
    return membership_id


async def _submit_work(db: AsyncSession, args: argparse.Namespace) -> object:
    """Write the first ``--count`` open slots of the current run as the assignee's records.

    ``--member`` keeps the slots of one account and ``--item`` those of the named items,
    ``--status draft`` stores them as saved and not submitted, and ``--at`` is the time they
    were saved or submitted (now by default).
    """
    task = await _task(db, args.task)
    held = [each for each in await _open_slots(db, task) if each.assignee_membership_id]
    if args.member is not None:
        mine = await _membership_of(db, task, args.member)
        held = [each for each in held if each.assignee_membership_id == mine]
    if args.item:
        held = [each for each in held if str(each.dataset_item_id) in args.item]
    if not 1 <= args.count <= len(held):
        raise SystemExit(f"--count has to be from 1 to {len(held)}, the slots still to submit")
    now = datetime.fromisoformat(args.at) if args.at is not None else datetime.now(UTC)
    submitted = args.status == "submitted"
    for slot in held[: args.count]:
        db.add(
            AnnotationRecord(
                task_id=slot.task_id,
                run_id=slot.task_run_id,
                assignment_id=slot.id,
                author_membership_id=slot.assignee_membership_id,
                answer_payload={"made_up": True, **({"mark": args.mark} if args.mark else {})},
                version=1,
                status="submitted" if submitted else "saved",
                saved_at=now,
                submitted_at=now if submitted else None,
            )
        )
    await db.commit()
    return {
        "id": args.task,
        "submitted": args.count if submitted else 0,
        "saved": 0 if submitted else args.count,
        "left": len(held) - args.count,
    }


def _exclusion(task: Task, slot: TaskAnnotationAssignment) -> TaskAnnotationExclusion:
    """Return the made-up exclusion of one slot, by the task's creator."""
    return TaskAnnotationExclusion(
        assignment_id=slot.id,
        excluded_by_user_id=task.created_by_user_id,
        reason="Made up for an e2e journey.",
    )


async def _exclude_work(db: AsyncSession, args: argparse.Namespace) -> object:
    """Exclude every slot of the current run that nobody submitted."""
    task = await _task(db, args.task)
    slots = await _open_slots(db, task)
    for slot in slots:
        db.add(_exclusion(task, slot))
    await db.commit()
    return {"id": args.task, "excluded": len(slots)}


async def _open_slots_of(
    db: AsyncSession, task: Task, args: argparse.Namespace
) -> list[TaskAnnotationAssignment]:
    """Return the slots ``--member`` holds of every ``--item`` and has not submitted."""
    mine = await _membership_of(db, task, args.member)
    held = {
        str(each.dataset_item_id): each
        for each in await _open_slots(db, task)
        if each.assignee_membership_id == mine
    }
    missing = [item for item in args.item if item not in held]
    if missing:
        raise SystemExit(f"{args.member} has no open slot of: {', '.join(missing)}")
    return [held[item] for item in args.item]


async def _move_items(db: AsyncSession, args: argparse.Namespace) -> object:
    """Take ``--member``'s slots of every ``--item`` away: to ``--to``, or back to the pool.

    A slot keeps its id, as when the application reassigns it. A person never holds two
    slots of one item, so one who already has a slot of it is refused.
    """
    task = await _task(db, args.task)
    slots = await _open_slots_of(db, task, args)
    target = None if args.to is None else await _membership_of(db, task, args.to)
    if target is not None:
        slot = TaskAnnotationAssignment
        taken = await db.scalar(
            select(func.count())
            .select_from(slot)
            .where(
                slot.task_run_id == slots[0].task_run_id,
                slot.dataset_item_id.in_([each.dataset_item_id for each in slots]),
                slot.assignee_membership_id == target,
            )
        )
        if taken:
            raise SystemExit(f"{args.to} already has a slot of one of these items")
    for each in slots:
        each.assignee_membership_id = target
        each.updated_at = datetime.now(UTC)
    await db.commit()
    return {"id": args.task, "moved": len(slots)}


async def _exclude_items(db: AsyncSession, args: argparse.Namespace) -> object:
    """Exclude the slots ``--member`` holds of every ``--item``."""
    task = await _task(db, args.task)
    slots = await _open_slots_of(db, task, args)
    for each in slots:
        db.add(_exclusion(task, each))
    await db.commit()
    return {"id": args.task, "excluded": len(slots)}


async def _use_up_pool(db: AsyncSession, task: Task) -> int:
    """Put every item the cycle has not used yet into the latest round's list; return how many."""
    cycle = await db.get_one(TaskRunCycle, task.current_run_cycle_id)
    run = await db.scalar(
        select(TaskRun)
        .join(TaskTrialRound, TaskTrialRound.id == TaskRun.trial_round_id)
        .where(TaskRun.task_run_cycle_id == cycle.id)
        .order_by(TaskTrialRound.round_no.desc())
        .limit(1)
    )
    if run is None:
        raise SystemExit(f"no round in task: {task.id}")
    taken = set(
        await db.scalars(
            select(TaskRunItem.dataset_item_id).where(TaskRunItem.task_run_cycle_id == cycle.id)
        )
    )
    position = await db.scalar(
        select(func.max(TaskRunItem.list_position)).where(TaskRunItem.task_run_id == run.id)
    )
    left = [
        item for item in await version_item_ids(db, cycle.dataset_version_id) if item not in taken
    ]
    for offset, item_id in enumerate(left, start=1):
        db.add(
            TaskRunItem(
                task_run_id=run.id,
                dataset_item_id=item_id,
                task_run_cycle_id=cycle.id,
                list_position=(position or 0) + offset,
            )
        )
    run.item_count += len(left)
    # The pool counts what the rounds drew by their sample counts, so the round says so too.
    latest = await db.get_one(TaskTrialRound, run.trial_round_id)
    latest.sampling_value += len(left)
    return len(left)


async def _set_pool(db: AsyncSession, args: argparse.Namespace) -> object:
    """Store the sample count, or use up the pool, bypassing the save rules."""
    if args.sampling_value is None and not args.use_up:
        raise SystemExit("set-pool needs --sampling-value or --use-up")
    task = await _task(db, args.task)
    if args.sampling_value is not None:
        task.sampling_value = args.sampling_value
    added = await _use_up_pool(db, task) if args.use_up else 0
    await db.commit()
    return {"id": args.task, "samplingValue": args.sampling_value, "usedUp": added}


async def _add_invitation(db: AsyncSession, args: argparse.Namespace) -> object:
    """Write one pending invitation per ``--email`` as ``--role``; print each link code."""
    task = await db.get(Task, uuid.UUID(args.task))
    if task is None:
        raise SystemExit(f"no task with that id: {args.task}")
    written: list[dict[str, str]] = []
    for email in args.email:
        token = new_opaque_token()
        invitation_id = uuid.uuid4()
        db.add(
            TaskMemberInvitation(
                id=invitation_id,
                task_id=task.id,
                email=normalize_email(email),
                task_role=args.role,
                token_hash=hash_token(token),
                invited_by_user_id=task.created_by_user_id,
            )
        )
        written.append({"id": str(invitation_id), "token": token})
    await db.commit()
    return written


def _add_add_invitation(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    invitation = commands.add_parser(
        "add-invitation", help="write pending invitations and print their link codes"
    )
    invitation.add_argument("--task", required=True, help="the task's id")
    invitation.add_argument(
        "--email", required=True, action="append", help="an invited Email; repeat for more"
    )
    invitation.add_argument("--role", choices=["reviewer", "annotator"], required=True)
    invitation.set_defaults(run=_add_invitation)


def _add_set_member(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    member = commands.add_parser(
        "set-member", help="give an account one task role with a status, or drop it"
    )
    member.add_argument("--task", required=True, help="the task's id")
    member.add_argument("--email", required=True, help="the member's Email")
    member.add_argument("--role", choices=_TASK_ROLES)
    member.add_argument("--status", choices=_MEMBERSHIP_STATUSES)
    member.add_argument("--drop", action="store_true", help="delete every membership row")
    member.add_argument(
        "--keep-other-roles", action="store_true", help="keep the account's other roles"
    )
    member.set_defaults(run=_set_member)


def _add_set_status(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    status = commands.add_parser("set-status", help="store one task's status")
    status.add_argument("--task", required=True, help="the task's id")
    status.add_argument("--status", choices=_STATUSES, required=True)
    status.set_defaults(run=_set_status)


def _add_trial_rounds(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    members = commands.add_parser("add-members", help="add several members to a task at once")
    members.add_argument("--task", required=True, help="the task's id")
    members.add_argument("--member", action="append", required=True, help="email:role[:removed]")
    members.set_defaults(run=_add_members)
    records = commands.add_parser("isolation-records", help="read the isolation change records")
    records.add_argument("--task", required=True, help="the task's id")
    records.set_defaults(run=_isolation_records)
    finish = commands.add_parser(
        "finish-round", help="end the latest round; the task waits for the IAA confirmation"
    )
    finish.add_argument("--task", required=True, help="the task's id")
    finish.add_argument("--iaa", choices=_IAA_STATUSES, required=True)
    finish.add_argument(
        "--value",
        action="append",
        default=[],
        help="OUTPUT_TYPE=NUMBER with --iaa computed; an output type not named has no value",
    )
    finish.set_defaults(run=_finish_round)
    submit = commands.add_parser("submit-work", help="submit slots of the current run")
    submit.add_argument("--task", required=True, help="the task's id")
    submit.add_argument("--count", type=int, required=True, help="how many, from the first")
    submit.add_argument("--member", help="only the slots of this account's email")
    submit.add_argument("--item", action="append", help="only the slots of this dataset item")
    submit.add_argument(
        "--status", choices=("submitted", "draft"), default="submitted", help="how they are stored"
    )
    submit.add_argument("--mark", help="a mark written into the made-up answer, to tell it apart")
    submit.add_argument(
        "--at", help="ISO 8601 time with an offset, when they were saved or submitted"
    )
    submit.set_defaults(run=_submit_work)
    exclude = commands.add_parser(
        "exclude-work", help="exclude the slots of the current run nobody submitted"
    )
    exclude.add_argument("--task", required=True, help="the task's id")
    exclude.set_defaults(run=_exclude_work)
    dataset = commands.add_parser("add-dataset", help="import made-up records and bind them")
    dataset.add_argument("--task", required=True, help="the task's id")
    dataset.add_argument("--rows", type=int, default=100, help="how many records")
    dataset.add_argument(
        "--marked",
        action="store_true",
        help="also a protected and an answer column, each record with marks of its own",
    )
    dataset.set_defaults(run=_add_dataset)
    pool = commands.add_parser("set-pool", help="store the sample count, or use up the pool")
    pool.add_argument("--task", required=True, help="the task's id")
    pool.add_argument("--sampling-value", type=int)
    pool.add_argument(
        "--use-up", action="store_true", help="put every item left into the latest round's list"
    )
    pool.set_defaults(run=_set_pool)


def _add_named_items(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    for name, run, text in (
        ("move-items", _move_items, "take named items of one member away"),
        ("exclude-items", _exclude_items, "exclude named items of one member"),
    ):
        named = commands.add_parser(name, help=text)
        named.add_argument("--task", required=True, help="the task's id")
        named.add_argument("--member", required=True, help="who holds them now, by email")
        named.add_argument("--item", action="append", required=True, help="a dataset item's id")
        if name == "move-items":
            named.add_argument("--to", help="who gets them; back to the pool when left out")
        named.set_defaults(run=run)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    add = commands.add_parser("add", help="add a task, its configuration and its members")
    add.add_argument("--creator", required=True, help="the creating account's Email")
    add.add_argument("--name", required=True)
    add.add_argument("--status", choices=_STATUSES, default="draft")
    add.add_argument("--outputs", default="single_label", help="comma-separated keys, in order")
    add.add_argument("--updated-at", help="ISO 8601 with an offset; now when left out")
    add.add_argument("--archived", action="store_true")
    add.add_argument("--member", action="append", default=[], help="email:role[:removed]")
    add.add_argument("--count", type=int, default=1, help="how many tasks, numbered")
    add.add_argument(
        "--reviewer-guideline", default="", help="the reviewers' guideline text of version 1"
    )
    add.set_defaults(run=_add)

    show = commands.add_parser("show", help="read one task back by id")
    show.add_argument("--id", required=True)
    show.set_defaults(run=_show)

    for name, run, text in (
        ("drop-cell", _drop_cell, "remove a system-role cell's row"),
        ("restore-cell", _restore_cell, "put a system-role cell back open"),
    ):
        command = commands.add_parser(name, help=text)
        command.add_argument("--role", choices=["user", "super_admin"], required=True)
        command.add_argument("--key", required=True)
        command.set_defaults(run=run)

    task_cell = commands.add_parser("set-task-cell", help="write one task-role cell on or off")
    task_cell.add_argument("--role", choices=_TASK_ROLES, required=True)
    task_cell.add_argument("--key", choices=_TASK_KEYS, required=True)
    task_cell.add_argument("--allowed", choices=["true", "false"], required=True)
    task_cell.set_defaults(run=_set_task_cell)
    _add_set_member(commands)
    _add_set_status(commands)
    _add_add_invitation(commands)
    _add_trial_rounds(commands)
    _add_named_items(commands)
    return parser


async def _main(args: argparse.Namespace) -> object:
    engine = create_engine(load_settings(DatabaseSettings))
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            return await args.run(db, args)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        _parser().print_help()
        raise SystemExit(2)
    print(json.dumps(asyncio.run(_main(_parser().parse_args()))))
