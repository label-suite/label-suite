"""A finished trial round with the answers of each annotator, for the tests of the agreement.

``add_answered_round`` imports the texts, publishes an ended round of all of them and writes one
slot and one record per answer, straight to the tables and in the form a submission stores. The
annotators are called by short names. Everything is made up and holds no ground-truth answer
(Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.iaa_measures import MAX_CELLS
from app.modules.task.models import (
    AnnotationRecord,
    MembershipStatus,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRunItem,
)
from app.modules.task.output_types import CATALOG_FILE, OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.service import IaaComputationService
from app.modules.task.service.iaa_answer_calculators import answer_calculators
from app.modules.task.work_states import AnnotationRecordStatus
from tests.factories.accounts import add_user
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import DEFAULT_CONFIG, add_membership
from tests.support.bound_dataset import write_dataset
from tests.support.frozen_settings import default_fragments
from tests.support.iaa import RoundCase, RoundState, add_iaa_task, add_job, round_state
from tests.support.large_records import WHEN
from tests.support.review_units import pending_unit
from tests.support.trial_rounds import add_trial_round

__all__ = [
    "AnsweredRound",
    "Annotator",
    "Sent",
    "add_answered_round",
    "add_answers",
    "computed",
    "only",
    "paths",
    "real_selector",
    "scores",
    "spans",
]

type Value = dict[str, Any] | None


@dataclass(frozen=True)
class Sent:
    """What one annotator did with one item.

    Attributes:
        values: The value of each output type; ``None`` for "unable to determine".
        minutes: How long after the others it was submitted.
        status: The state of the record.
        excluded: Whether the slot was excluded afterwards.
        record_id: The identifier of the record, when it matters.
    """

    values: Mapping[str, Value]
    minutes: int = 0
    status: AnnotationRecordStatus = "submitted"
    excluded: bool = False
    record_id: uuid.UUID | None = None


@dataclass(frozen=True)
class Annotator:
    """An annotator of the task."""

    user_id: uuid.UUID
    membership_id: uuid.UUID


@dataclass
class AnsweredRound:
    """The round and who answered it.

    Attributes:
        case: The round, its run and the leader who triggers its jobs.
        items: The items of the round, in list order.
        annotators: The annotators by name.
        records: The records by the place of the item, from 0, and the annotator's name.
    """

    case: RoundCase
    items: tuple[uuid.UUID, ...]
    annotators: dict[str, Annotator]
    records: dict[tuple[int, str], uuid.UUID] = field(default_factory=dict)


def paths(*labels: str) -> dict[str, Any]:
    """Return a value of labels; ``A/B`` is a path of two."""
    return {"paths": [label.split("/") for label in labels]}


def scores(**given: float) -> dict[str, Any]:
    """Return a value of scores by dimension."""
    return {"scores": [{"dimension": name, "value": value} for name, value in given.items()]}


def spans(*marked: tuple[int, int, str], **where: int) -> dict[str, Any]:
    """Return a value of spans, all in the same ``segment`` or ``utterance`` when it is given."""
    return {
        "spans": [
            {"label": label, "text": "x" * (end - start), "start": start, "end": end, **where}
            for start, end, label in marked
        ]
    }


def _payload(outputs: Sequence[str], values: Mapping[str, Value]) -> dict[str, Any]:
    return {
        "outputs": [
            {
                "kind": key,
                "value": values[key],
                "bypassed": values[key] is None,
                "bypass_reason": "made up" if values[key] is None else "",
            }
            for key in outputs
        ]
    }


async def _annotators(
    db: AsyncSession, task_id: uuid.UUID, names: Sequence[str], rejoined: Mapping[str, str]
) -> dict[str, Annotator]:
    found: dict[str, Annotator] = {}
    for name in names:
        before = rejoined.get(name)
        if before is None:
            email = f"{uuid.uuid4().hex}@example.com"
            user_id = (await add_user(db, email=email, plain=None)).id
        else:
            user_id = found[before].user_id
        # Whoever joined again was removed first: an account has one effective membership.
        status: MembershipStatus = "removed" if name in rejoined.values() else "active"
        member = await add_membership(
            db, task_id=task_id, user_id=user_id, membership_status=status
        )
        found[name] = Annotator(user_id, member.id)
    return found


async def add_answered_round(
    db: AsyncSession,
    answers: Sequence[Mapping[str, Sent]],
    *,
    outputs: Sequence[str] = ("single_label",),
    settings: Mapping[str, Mapping[str, Any]] | None = None,
    records: Sequence[Mapping[str, Any]] | bytes | SourceFile | None = None,
    roles: Mapping[str, str] | None = None,
    rejoined: Mapping[str, str] | None = None,
    config: Mapping[str, Any] | None = None,
    per_item: int = 2,
) -> AnsweredRound:
    """Write and commit a task whose only round is ended and answered.

    Args:
        db: The test session; committed.
        answers: For each item what each annotator did, by name.
        outputs: The output types.
        settings: Fields of their settings that differ from the defaults.
        records: The records of the dataset, one per item; a short text each when
            omitted. Bytes when the spelling matters, or a whole source file when it has
            protected columns: at least two records.
        roles: The roles of its public columns; only an input ``text`` when omitted.
        rejoined: Names whose account is that of an earlier name, removed before.
        config: More keys of the stored settings.
        per_item: How many annotators the published list gave each item to.
    """
    fragments = default_fragments(*(key for key in outputs if OUTPUT_TYPE_CATALOG.is_known(key)))
    for key, own in (settings or {}).items():
        fragments[key] = {**fragments[key], **own}
    given_roles = dict(roles or {"text": "input"})
    task_id, leader = await add_iaa_task(
        db,
        outputs=outputs,
        email=f"{uuid.uuid4().hex}@example.com",
        config={
            **DEFAULT_CONFIG,
            "outputs": list(outputs),
            "output_configs": fragments,
            "field_role_map": given_roles,
            **(config or {}),
        },
    )
    task = await db.get_one(Task, task_id)
    if isinstance(records, SourceFile):
        file = records
    elif isinstance(records, bytes):
        file = source_file(records, public=list(given_roles))
    else:
        # An import takes no file of a single record, so there is one more than is answered.
        texts = list(records or [{"text": "made-up text"} for _ in answers])
        file = source_file([*texts, texts[-1]], public=list(given_roles))
    dataset = await write_dataset(db, task.created_by_user_id, files=[file])
    await db.execute(
        update(Task).where(Task.id == task_id).values(dataset_version_id=dataset.version_id)
    )
    names = list(dict.fromkeys(name for item in answers for name in item))
    people = await _annotators(db, task_id, names, rejoined or {})
    return await add_answers(
        db, task_id, leader, people, dataset.items, answers, outputs, per_item=per_item
    )


async def add_answers(
    db: AsyncSession,
    task_id: uuid.UUID,
    leader: uuid.UUID,
    people: dict[str, Annotator],
    items: Sequence[uuid.UUID],
    answers: Sequence[Mapping[str, Sent]],
    outputs: Sequence[str],
    *,
    per_item: int = 2,
) -> AnsweredRound:
    """Write and commit the next round of a task, ended, with these answers to these items."""
    row = await add_trial_round(
        db, task_id, item_count=len(answers), per_item=per_item, ended=True, holders=()
    )
    own = tuple(items[: len(answers)])
    found = AnsweredRound(RoundCase(task_id, row.round_id, row.run_id, leader), own, people)
    for position, (item, sent) in enumerate(zip(own, answers, strict=True), start=1):
        db.add(
            TaskRunItem(
                task_run_id=row.run_id,
                dataset_item_id=item,
                task_run_cycle_id=row.cycle_id,
                list_position=position,
            )
        )
        await db.flush()
        for slot_no, (name, each) in enumerate(sent.items(), start=1):
            found.records[position - 1, name] = await _answer(
                db, found, item, slot_no, people[name], _payload(outputs, each.values), each
            )
    await db.commit()
    return found


async def _answer(
    db: AsyncSession,
    found: AnsweredRound,
    item: uuid.UUID,
    slot_no: int,
    person: Annotator,
    payload: dict[str, Any],
    sent: Sent,
) -> uuid.UUID:
    slot = TaskAnnotationAssignment(
        id=uuid.uuid4(),
        task_id=found.case.task_id,
        task_run_id=found.case.run_id,
        dataset_item_id=item,
        slot_no=slot_no,
        assignee_membership_id=person.membership_id,
        created_at=WHEN,
        updated_at=WHEN,
    )
    db.add(slot)
    await db.flush()
    at: datetime = WHEN + timedelta(minutes=sent.minutes)
    record = AnnotationRecord(
        id=sent.record_id or uuid.uuid4(),
        task_id=found.case.task_id,
        run_id=found.case.run_id,
        assignment_id=slot.id,
        author_membership_id=person.membership_id,
        answer_payload=payload,
        version=1,
        status=sent.status,
        saved_at=at,
        submitted_at=at if sent.status == "submitted" else None,
        abandoned_at=at if sent.status == "abandoned" else None,
    )
    db.add(record)
    if sent.status == "submitted":
        db.add(pending_unit(slot))
    if sent.excluded:
        task = await db.get_one(Task, found.case.task_id)
        db.add(
            TaskAnnotationExclusion(
                assignment_id=slot.id, excluded_by_user_id=task.created_by_user_id, reason="made up"
            )
        )
    await db.flush()
    return record.id


def real_selector(*more: Mapping[str, Any], limit: int = MAX_CELLS) -> IaaCalculatorSelector:
    """Return a selector over the shipped output types and the real measures.

    Args:
        more: Further registered output types.
        limit: The most cells a measure may need.
    """
    entries = json.loads(CATALOG_FILE.read_text("utf-8"))
    catalog = OutputTypeCatalog.from_entries([*entries, *more])
    return IaaCalculatorSelector(
        catalog, answer_calculators(catalog, limit=limit), stand_in_enabled=False
    )


async def computed(
    app: LabelSuiteCelery,
    db: AsyncSession,
    made: AnsweredRound,
    selector: IaaCalculatorSelector | None = None,
) -> RoundState:
    """Compute the round in a worker session and return it as it is stored.

    A failure is recorded the way the Celery task does it.
    """
    job_id = await add_job(db, made.case)
    chosen = selector or real_selector()
    with worker_session(app) as session:
        service = IaaComputationService(session, chosen)
        try:
            service.run(job_id, "message-1")
        except PermanentIaaError as error:
            service.fail(job_id, error.reason)
    return await round_state(db, made.case)


def only(state: RoundState) -> dict[str, Any]:
    """Return the one entry of a round that was computed."""
    assert state.status == "done", state.jobs
    assert state.result is not None
    (entry,) = state.result.outputs
    return entry
