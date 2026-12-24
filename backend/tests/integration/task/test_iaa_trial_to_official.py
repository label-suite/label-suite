"""From a trial round to the official run without the stand-in (iaa-computing 7.1, design D7).

Spec ``iaa-measures`` 「從試標走到正式標記不用替身」. Publishing, answering, reading the overview
and starting the official run go through the real routes. No review can be recorded yet, so the
test hands its own review source to the last closing action, and ``REVIEW_PROGRESS`` of the
product is not replaced. Walking the same way on the screens is for #1350.
"""

import uuid
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.answer_revision import encode
from app.modules.task.models import Task, TaskAnnotationAssignment, TaskTrialIaaResult
from tests.conftest import make_test_database_settings
from tests.support.annotation_list import member_of, set_config
from tests.support.annotation_work import WorkRun
from tests.support.annotation_writes import label, send_write, write_body
from tests.support.browser import Browser
from tests.support.closing import Closer, RunningTask
from tests.support.frozen_settings import default_fragments
from tests.support.iaa import worker_app
from tests.support.publications import (
    ReadyTask,
    StoredRun,
    add_ready_task,
    official,
    overview_path,
    published,
    stored_runs,
)
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

ANSWERS = (("positive",) * 3, ("negative", "negative", "positive"), ("negative", "negative", None))
"""What each of three annotators says of three items; nobody holds the last slot.

By hand: of 1 - Do/De with 8 pairable values, 4 of each label, Do = 2/8 and De = 32/56, so the
value is 1 - 7/16 = 0.5625. The pairs have 1, 0 and 0, whose deviation is sqrt(1/3).
"""


@pytest.fixture
def in_process(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The worker's app with the stand-in off, which computes inside the sending.

    The setting for it exists on the Lite tier only, so it is switched on past the settings.
    """
    with worker_app(make_test_database_settings(tmp_path)) as app:
        app.conf.task_always_eager = True
        yield app


async def test_from_the_trial_to_the_official_run(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    in_process: LabelSuiteCelery,
) -> None:
    """Scenario: 從發布試標走到開始正式標記."""
    ready = await add_ready_task(
        audit_client, audit_db, sampling_value=3, min_annotators=3, annotators=0
    )
    await set_config(audit_db, ready.id, output_configs=default_fragments("single_label"))
    people = [
        await sign_in(audit_client, audit_db, f"{name}@example.com", Role(ready.id, "annotator"))
        for name in "abc"
    ]
    members = [await member_of(audit_db, ready.id, f"{name}@example.com") for name in "abc"]
    await published(ready)
    [run] = await stored_runs(audit_db, ready.id)
    slots = await _slots(audit_db, run.run.id)

    for item, answers in zip(run.items, ANSWERS, strict=True):
        for person, member, answer in zip(people, members, answers, strict=True):
            slot = slots[item, member]
            if answer is None:
                left_over = await _unassigned(audit_db, slot)
            else:
                await _submit(person, ready, item, slot, answer)
    await _finish(migrated_engine, in_process, ready, run, left_over)

    response = await ready.leader.request("GET", overview_path(ready.id))
    data = response.json()["data"]
    assert data["status"] == "waiting_iaa_confirmation"
    [trial] = data["rounds"]
    [result] = trial["agreement"]["outputs"]
    assert (trial["iaaStatus"], trial["agreement"]["result"]) == ("computed", "failed")
    assert (result["value"], result["std"], result["met"]) == (0.5625, 0.57735026919, False)
    stored = (await audit_db.scalars(select(TaskTrialIaaResult))).one()
    assert "stand-in/1" not in (stored.algorithm_version, *_versions(stored))

    await published(ready, official(1))

    task = await audit_db.get_one(Task, ready.id, populate_existing=True)
    assert task.status == "official_run_in_progress"


def _versions(stored: TaskTrialIaaResult) -> list[str]:
    return [entry["algorithm_version"] for entry in stored.result_payload["per_output"]]


async def _slots(
    db: AsyncSession, run_id: uuid.UUID
) -> dict[tuple[uuid.UUID, uuid.UUID | None], uuid.UUID]:
    """Return the slots of a run by item and holder."""
    slot = TaskAnnotationAssignment
    rows = await db.execute(
        select(slot.dataset_item_id, slot.assignee_membership_id, slot.id).where(
            slot.task_run_id == run_id
        )
    )
    return {(item, holder): slot_id for item, holder, slot_id in rows}


async def _submit(
    person: Browser, ready: ReadyTask, item: uuid.UUID, slot: uuid.UUID, answer: str
) -> None:
    body = write_body([label(answer)], encode(slot, None, 0))
    response = await send_write(person, ready.id, item, "submission", body)
    assert response.status_code == 200, response.text


async def _unassigned(db: AsyncSession, slot: uuid.UUID) -> uuid.UUID:
    """Take the slot from its holder, as after a member was removed."""
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot)
        .values(assignee_membership_id=None)
    )
    await db.commit()
    return slot


async def _finish(
    engine: AsyncEngine,
    app: LabelSuiteCelery,
    ready: ReadyTask,
    run: StoredRun,
    slot: uuid.UUID,
) -> None:
    """Exclude the slot nobody holds, the last closing action; the round ends and is computed."""
    assert run.round is not None
    work = WorkRun(ready.id, run.cycle.id, run.run.id)
    closer = await Closer.of(
        engine, app, RunningTask(ready, "dry_run", run.round.id, work, (slot,))
    )
    await closer.exclude(0)
