"""Arrange task state for the e2e journeys directly in this run's database.

The endpoint that creates a task exists, but it always makes the signed-in account the
creator, stamps the current time and adds no other member. The task list journeys need to
choose the creator, the update time, the archive state and the members, so they still write
their tasks the way the backend's own test factory does
(``backend/tests/factories/tasks.py``): through the ORM, a task with its first
configuration and guideline versions in one transaction, then the memberships. The
guideline version is empty, as when the last step of New Task is left empty, unless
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
status. ``turn-off-bypass`` stores a switch off that the API only stores on (#1159), which
only a draft from before that rule can hold. ``declare-prefill`` stores the column an output
type of a draft is prefilled from (annotation-answering A7), which no page or API can set yet.
``add-invitation`` writes pending invitations
and prints their link codes (task-members-settings design D19): only for a journey where an
already signed-in invitee opens the link, or one that needs many rows in the member list, so
no mail has to be sent for them. Like the backend, it stores only each code's hash.
``--sent-days-ago`` there, and ``age-invitation`` for one that a real mail went out for, move the
last time it was sent into the past, so a journey can meet an invitation past its 7 days
(invitation-expiry task 2.3).

A task gets its dataset through the real API: ``createTask`` carries it. A task made by
``add`` is only a row for the lists and has none; ``add-old-draft`` makes a draft from before
#1200, whose settings the page can read although it has no dataset (design D11).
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
page reassigns or excludes a single item yet. ``lose-guideline-file`` takes one file of the
annotators' instructions out of the private storage and leaves the database as it is
(annotation-workspace-instructions task 7.1): the platform has no way to lose a file.
``add-team`` adds the people of a new task, accounts and memberships, in one run and one
transaction: starting this script costs about a second, most of it loading the backend, so an
account at a time made up over half of an annotation journey (#1353). It reads the people as
JSON on standard input, because their passwords must not be arguments, and names the step that
failed.
``give-unit`` hands one review unit to a named reviewer, and ``review-unit`` leaves it disputed or
finalized as sending a review will (annotation-review-unit task 9.1): nothing can send one yet.

Run from ``backend/`` with ``uv run python <this file> <command> ...`` and the run's
``SQLITE_PATH`` in the environment. The file has to lie under ``e2e/test-results/``; with
any other file, or with ``DATABASE_URL`` set, the script ends with an error before it loads
any database code (task-lifecycle spec e2e-testing). Output is one JSON document on
standard output.
"""

import argparse
import asyncio
import hashlib
import json
import os
import sys
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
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

from sqlalchemy import ColumnElement, and_, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.audit import AuditEvent
from app.core.config import DatabaseSettings, WorkerSettings, load_settings
from app.core.db import create_engine
from app.core.email_identity import normalize_email
from app.core.passwords import PasswordHasher
from app.core.permissions import PERMISSION_REGISTRY
from app.core.tokens import hash_token, new_opaque_token
from app.core.upload_storage import UploadDeleteOutcome, UploadStorage
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission
from app.modules.dataset.service.source import version_item_ids
from app.modules.task.guideline_attachments import guideline_scope
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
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
from app.modules.task.repository.review_drafts import ReviewDraftRepository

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
    payload = args.config or {"input_type": "single", "outputs": args.outputs.split(",")}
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


_OLD_DRAFT_CONFIG: dict[str, object] = {
    "categories": ["classification"],
    "input_type": "single_item",
    "outputs": ["single_label"],
    "output_configs": {
        "single_label": {
            "label_options": [
                {"name": "positive", "color": "#10B981"},
                {"name": "negative", "color": "#EF4444"},
            ],
            "allow_bypass": True,
        }
    },
    "field_role_map": {"text": "input", "label": "output"},
    "list_title": None,
    "thread_field_map": None,
    "row_source": [],
    "dataset_record_count": 100,
}
"""What New Task stored before it sent a dataset, as ``OLD_DRAFT_CONFIG`` in
``backend/tests/factories/tasks.py``."""


async def _add_old_draft(db: AsyncSession, args: argparse.Namespace) -> object:
    """Add a draft without a dataset whose settings can be read, led by ``--leader``."""
    row = argparse.Namespace(
        creator=args.leader,
        config=_OLD_DRAFT_CONFIG,
        updated_at=None,
        status="draft",
        archived=False,
        reviewer_guideline="",
        member=[f"{args.leader}:project_leader"],
    )
    return {"id": str(await _add_one(db, row, args.name)), "name": args.name}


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


@contextmanager
def _step(name: str) -> Iterator[None]:
    """End the script with ``name`` when the step fails; the cause never holds a password."""
    try:
        yield
    except SystemExit as error:  # a shared helper's own message, such as an unknown task
        raise SystemExit(f"add-team failed at: {name}: {error}") from None
    except Exception as error:
        raise SystemExit(f"add-team failed at: {name}: {type(error).__name__}: {error}") from None


async def _add_team(db: AsyncSession, args: argparse.Namespace) -> object:
    """Add every person on standard input as an active account and a member of the task.

    The input is a JSON list of ``{"email", "name", "role", "password"}``. The accounts are
    those ``account_db.py add`` makes. Each is hashed before the first write, so the database
    is not locked meanwhile, and nothing is kept when a step fails.
    """
    with _step("reading the people from standard input"):
        people = [
            (each["email"], each["name"], each["role"], each["password"])
            # TypeScript sends UTF-8, which is not the default encoding of Python on Windows.
            for each in json.loads(sys.stdin.buffer.read().decode("utf-8"))
        ]
    with _step(f"finding the task {args.task}"):
        task = await _task(db, args.task)
    hashes = []
    for email, _, role, password in people:
        with _step(f"hashing the password of the {role} {email}"):
            hashes.append(await PasswordHasher().hash(password))
    ids = []
    for (email, name, role, _), hashed in zip(people, hashes, strict=True):
        with _step(f"adding the account of the {role} {email}"):
            user = User(
                id=uuid.uuid4(),
                email=normalize_email(email),
                name=name,
                hashed_password=hashed,
                role="user",
                is_active=True,
                is_seeder=False,
            )
            db.add(user)
            await db.flush()
        with _step(f"making {email} a member of the task as {role}"):
            db.add(
                TaskMembership(
                    id=uuid.uuid4(),
                    task_id=task.id,
                    user_id=user.id,
                    task_role=role,
                    membership_status="active",
                )
            )
            await db.flush()
        ids.append(str(user.id))
    with _step("committing the team"):
        await db.commit()
    return {"ids": ids}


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


async def _turn_off_bypass(db: AsyncSession, args: argparse.Namespace) -> object:
    """Store the switch of ``--output-type`` off in the task's current settings.

    The API stores a switch the platform keeps on as on, so a draft from before that
    rule (#1159) can only be made here.
    """
    task = await _task(db, args.task)
    version = await db.get(TaskConfigVersion, task.current_config_version_id)
    stored = None if version is None else version.config_payload["output_configs"]
    if version is None or stored is None or "allow_bypass" not in stored.get(args.output_type, {}):
        raise SystemExit(f"the task's settings have no such switch: {args.output_type}")
    settings = {**stored, args.output_type: {**stored[args.output_type], "allow_bypass": False}}
    version.config_payload = {**version.config_payload, "output_configs": settings}
    await db.commit()
    return {"id": args.task, "off": args.output_type}


async def _declare_prefill(db: AsyncSession, args: argparse.Namespace) -> object:
    """Store the column ``--output-type`` is prefilled from in a draft's current settings.

    Its role is stored with it: the API refuses a background column in which a record has no
    value, and such a column is what a journey about a missing value needs.
    """
    task = await _task(db, args.task)
    version = await db.get(TaskConfigVersion, task.current_config_version_id)
    if version is None or task.status != "draft":
        raise SystemExit("only a draft's settings can still be written")
    payload = version.config_payload
    declared = {**payload.get("prefill_fields", {}), args.output_type: args.column}
    roles = {**payload["field_role_map"], args.column: args.role}
    order = [name for name in payload["field_order"] if name != args.column] + [args.column]
    changed = {"prefill_fields": declared, "field_role_map": roles, "field_order": order}
    version.config_payload = {**payload, **changed}
    await db.commit()
    return {"id": args.task, "declared": declared}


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
    were saved or submitted (now by default). A submitted one gets its review unit, as a real
    submission does, but no reviewer; the next real submission of the run hands it out.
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
        if submitted:
            db.add(
                AnnotationReviewUnit(
                    assignment_id=slot.id,
                    task_id=slot.task_id,
                    run_id=slot.task_run_id,
                    dataset_item_id=slot.dataset_item_id,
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


async def _unit_and_reviewer(
    db: AsyncSession, args: argparse.Namespace
) -> tuple[AnnotationReviewUnit, uuid.UUID]:
    """Return ``--unit`` of the task and the active reviewer membership of ``--to``."""
    task = await _task(db, args.task)
    unit = await db.get(AnnotationReviewUnit, uuid.UUID(args.unit))
    if unit is None or unit.task_id != task.id:
        raise SystemExit(f"no review unit in task: {args.unit}")
    reviewer = await db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task.id,
            TaskMembership.user_id == await _user_id(db, args.to),
            TaskMembership.task_role == "reviewer",
            TaskMembership.membership_status == "active",
        )
    )
    if reviewer is None:
        raise SystemExit(f"no active reviewer in task: {args.to}")
    return unit, reviewer


async def _hand_over(db: AsyncSession, unit: AnnotationReviewUnit, reviewer: uuid.UUID) -> None:
    """Make the unit ``reviewer``'s; the draft of who had it ends, as when the platform does it."""
    held_by = unit.reviewer_membership_id
    if held_by is not None and held_by != reviewer:
        drafts = ReviewDraftRepository(db)
        await drafts.invalidate(held_by, [unit.assignment_id], datetime.now(UTC))
    unit.reviewer_membership_id = reviewer


async def _give_unit(db: AsyncSession, args: argparse.Namespace) -> object:
    """Hand ``--unit``, which nobody reviewed yet, to the reviewer ``--to``."""
    unit, reviewer = await _unit_and_reviewer(db, args)
    if unit.review_version:
        raise SystemExit(f"already reviewed: {args.unit}")
    await _hand_over(db, unit, reviewer)
    await db.commit()
    return {"id": args.task, "unit": args.unit, "to": args.to}


async def _review_unit(db: AsyncSession, args: argparse.Namespace) -> object:
    """Leave one review of ``--unit`` by ``--to``, after which it is ``--state``."""
    unit, reviewer = await _unit_and_reviewer(db, args)
    if unit.review_version:
        raise SystemExit(f"already reviewed: {args.unit}")
    now = datetime.now(UTC)
    await _hand_over(db, unit, reviewer)
    unit.review_version = 1
    unit.reviewed_at = now
    unit.settled_at = now if args.state == "finalized" else None
    db.add(
        AnnotationReviewRevision(
            assignment_id=unit.assignment_id,
            version=1,
            answer_version=1,
            decision_payload={"outputs": []},
            submitted_at=now,
        )
    )
    await db.commit()
    return {"id": args.task, "unit": args.unit, "state": args.state}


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


async def _lose_guideline_file(db: AsyncSession, args: argparse.Namespace) -> object:
    """Delete one annotators' attachment of the newest guideline version from the storage."""
    task_id = uuid.UUID(args.task)
    version = await db.scalar(
        select(TaskGuidelineVersion)
        .where(TaskGuidelineVersion.task_id == task_id)
        .order_by(TaskGuidelineVersion.version_no.desc())
        .limit(1)
    )
    if version is None or args.index >= len(version.annotator_guideline_assets):
        raise SystemExit(f"no annotators' file {args.index} of that task: {args.task}")
    asset = version.annotator_guideline_assets[args.index]
    storage = UploadStorage(load_settings(WorkerSettings).upload_storage_root)
    if storage.delete(guideline_scope(task_id), asset["object_key"]) != UploadDeleteOutcome.DELETED:
        raise SystemExit("the file was not there")
    return {"id": args.task, "lost": asset["filename"]}


async def _add_invitation(db: AsyncSession, args: argparse.Namespace) -> object:
    """Write one pending invitation per ``--email`` as ``--role``; print each link code."""
    task = await db.get(Task, uuid.UUID(args.task))
    if task is None:
        raise SystemExit(f"no task with that id: {args.task}")
    sent = _days_ago(args.sent_days_ago)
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
                created_at=sent,
            )
        )
        written.append({"id": str(invitation_id), "token": token})
    await db.commit()
    return written


async def _age_invitation(db: AsyncSession, args: argparse.Namespace) -> object:
    """Move the last time one pending invitation was sent to ``--sent-days-ago``."""
    invitation = await db.scalar(
        select(TaskMemberInvitation).where(
            TaskMemberInvitation.task_id == uuid.UUID(args.task),
            TaskMemberInvitation.email == normalize_email(args.email),
            TaskMemberInvitation.task_role == args.role,
        )
    )
    if invitation is None:
        raise SystemExit(f"no pending invitation of {args.email} as {args.role}")
    sent = _days_ago(args.sent_days_ago)
    if invitation.resent_at is None:
        invitation.created_at = sent
    else:
        invitation.resent_at = sent
    await db.commit()
    return {"id": str(invitation.id), "sentAt": sent.isoformat()}


def _days_ago(days: float) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


def _add_add_invitation(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    invitation = commands.add_parser(
        "add-invitation", help="write pending invitations and print their link codes"
    )
    invitation.add_argument("--task", required=True, help="the task's id")
    invitation.add_argument(
        "--email", required=True, action="append", help="an invited Email; repeat for more"
    )
    invitation.add_argument("--role", choices=["reviewer", "annotator"], required=True)
    invitation.add_argument(
        "--sent-days-ago", type=float, default=0.0, help="how long ago the mail went out"
    )
    invitation.set_defaults(run=_add_invitation)
    age = commands.add_parser(
        "age-invitation", help="move the last time a pending invitation was sent into the past"
    )
    age.add_argument("--task", required=True, help="the task's id")
    age.add_argument("--email", required=True, help="the invited Email")
    age.add_argument("--role", choices=["reviewer", "annotator"], required=True)
    age.add_argument("--sent-days-ago", type=float, required=True)
    age.set_defaults(run=_age_invitation)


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
    bypass = commands.add_parser(
        "turn-off-bypass", help="store one output type's switch off, as before it was fixed"
    )
    bypass.add_argument("--task", required=True, help="the task's id")
    bypass.add_argument("--output-type", required=True, help="the output type's key")
    bypass.set_defaults(run=_turn_off_bypass)
    declare = commands.add_parser(
        "declare-prefill", help="store the column an output type of a draft is prefilled from"
    )
    declare.add_argument("--task", required=True, help="the task's id")
    declare.add_argument("--output-type", required=True, help="the output type's key")
    declare.add_argument("--column", required=True, help="the column's name")
    declare.add_argument("--role", choices=["input", "evidence"], default="evidence")
    declare.set_defaults(run=_declare_prefill)


def _add_add_team(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    team = commands.add_parser(
        "add-team", help="add new accounts as a task's members; JSON on stdin"
    )
    team.add_argument("--task", required=True, help="the task's id")
    team.set_defaults(run=_add_team)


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


def _add_review_units(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    for name, run, text in (
        ("give-unit", _give_unit, "hand a review unit to a reviewer"),
        ("review-unit", _review_unit, "leave a review unit disputed or finalized"),
    ):
        unit = commands.add_parser(name, help=text)
        unit.add_argument("--task", required=True, help="the task's id")
        unit.add_argument("--unit", required=True, help="the review unit's id")
        unit.add_argument("--to", required=True, help="whose it is from now on, by email")
        if name == "review-unit":
            unit.add_argument("--state", choices=("disputed", "finalized"), required=True)
        unit.set_defaults(run=run)


def _add_lose_guideline_file(
    commands: "argparse._SubParsersAction[argparse.ArgumentParser]",
) -> None:
    lose = commands.add_parser(
        "lose-guideline-file", help="take one annotators' file out of the storage"
    )
    lose.add_argument("--task", required=True, help="the task's id")
    lose.add_argument("--index", type=int, default=0, help="its place in the list, from 0")
    lose.set_defaults(run=_lose_guideline_file)


def _add_add_old_draft(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    old_draft = commands.add_parser(
        "add-old-draft", help="add a draft without a dataset, its settings readable"
    )
    old_draft.add_argument("--leader", required=True, help="the creator's and leader's Email")
    old_draft.add_argument("--name", required=True)
    old_draft.set_defaults(run=_add_old_draft)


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
    add.set_defaults(run=_add, config=None)

    _add_add_old_draft(commands)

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
    _add_add_team(commands)
    _add_trial_rounds(commands)
    _add_named_items(commands)
    _add_review_units(commands)
    _add_lose_guideline_file(commands)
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
