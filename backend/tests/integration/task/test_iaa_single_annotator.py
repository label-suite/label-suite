"""Rounds of one annotator, computed for real, and on to the official run (single-annotator 3.3).

Spec ``task-overview`` 「每種輸出類型的 IAA 照同一套規則寫出來」 and ``task-publication`` 「發布
當下的人數不夠就擋下」. Publishing, answering, reading the overview, starting the official run and
completing the task go through the real routes, and the shipped measures compute. No review can be
sent yet (#1229), so the units are settled by the test, and an empty closing action ends the round.
"""

import uuid
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.answer_revision import encode
from app.modules.task.closing import LockedRun
from app.modules.task.models import TaskAnnotationAssignment, TaskTrialIaaResult
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from app.modules.task.work_states import RunType
from tests.conftest import make_test_database_settings
from tests.support.annotation_list import member_of, set_config
from tests.support.annotation_work import WorkRun
from tests.support.annotation_writes import output, write_body, write_path
from tests.support.browser import Browser
from tests.support.closing import Closer, RunningTask
from tests.support.frozen_settings import default_fragments
from tests.support.iaa import worker_app
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import (
    ReadyTask,
    StoredRun,
    add_ready_task,
    official,
    overview_path,
    published,
    stored_runs,
)
from tests.support.review_units import review_unit
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task

pytestmark = pytest.mark.integration

LABEL, LABELS, SEQUENCE, TEXT = "single_label", "multi_label", "sequence_tagging", "free_text"
VALUES: Mapping[str, Any] = {
    LABEL: {"paths": [["positive"]]},
    LABELS: {"paths": [["surprise"]]},
    SEQUENCE: {"spans": [{"label": "PER", "text": "text", "start": 0, "end": 4}]},
    TEXT: {"text": "made up"},
}
OTHER_LABEL = {"paths": [["negative"]]}
SAMPLE, REST = 3, 8


@pytest.fixture
def in_process(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The worker's app with the stand-in off, which computes inside the sending."""
    with worker_app(make_test_database_settings(tmp_path)) as app:
        app.conf.task_always_eager = True
        yield app


@dataclass
class Scene:
    """A task with its annotators, who answer through the real route."""

    client: httpx.AsyncClient
    db: AsyncSession
    engine: AsyncEngine
    app: LabelSuiteCelery
    ready: ReadyTask
    people: dict[uuid.UUID, Browser]
    outputs: Sequence[str]

    async def overview(self) -> dict[str, Any]:
        response = await self.ready.leader.request("GET", overview_path(self.ready.id))
        assert response.status_code == 200, response.text
        data: dict[str, Any] = response.json()["data"]
        return data

    async def slots(self, run: StoredRun) -> list[TaskAnnotationAssignment]:
        slot = TaskAnnotationAssignment
        found = await self.db.scalars(select(slot).where(slot.task_run_id == run.run.id))
        return list(found)

    async def trial(self) -> StoredRun:
        """Publish R1, answer all of it, settle every unit and end it; it is computed then."""
        await published(self.ready)
        [run] = await stored_runs(self.db, self.ready.id)
        order = {item: position for position, item in enumerate(run.items)}
        slots = await self.slots(run)
        for slot in slots:
            # The first item is another label than the rest, or there is nothing to agree on.
            first = order[slot.dataset_item_id] == 0
            answers = [
                output(kind, OTHER_LABEL if first and kind == LABEL else VALUES[kind])
                for kind in self.outputs
            ]
            await self.submit(slot, answers, "dry_run")
        await self.settle(slots)
        assert run.round is not None
        work = WorkRun(self.ready.id, run.cycle.id, run.run.id)
        running = RunningTask(self.ready, "dry_run", run.round.id, work, ())
        closer = await Closer.of(self.engine, self.app, running, reviews=REVIEW_PROGRESS)

        async def nothing(_db: AsyncSession, _locked: LockedRun) -> None:
            """The last closing action, which finds everything done."""

        await closer.run(nothing)
        return run

    async def submit(
        self, slot: TaskAnnotationAssignment, answers: Sequence[dict[str, Any]], run_type: RunType
    ) -> None:
        """Submit a slot as whoever holds it."""
        assert slot.assignee_membership_id is not None
        response = await self.people[slot.assignee_membership_id].request(
            "PUT",
            write_path(self.ready.id, slot.dataset_item_id, "submission"),
            csrf=True,
            params={"runType": run_type},
            json=write_body(answers, encode(slot.id, None, 0)),
        )
        assert response.status_code == 200, response.text

    async def settle(self, slots: Sequence[TaskAnnotationAssignment]) -> None:
        for slot_id in [slot.id for slot in slots]:
            await review_unit(self.db, slot_id, self.ready.reviewers[0], settled=True)


@pytest.fixture
async def make(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    in_process: LabelSuiteCelery,
) -> Any:
    """Return a function that makes a scene."""

    async def scene(*outputs: str, minimum: int = 1, annotators: int = 1) -> Scene:
        ready = await add_ready_task(
            audit_client,
            audit_db,
            rows=SAMPLE + REST,
            sampling_value=SAMPLE,
            min_annotators=minimum,
            annotators=0,
            arbiters=0,
            outputs=outputs,
        )
        await set_config(
            audit_db,
            ready.id,
            output_configs=default_fragments(*outputs),
            field_role_map={"text": "input"},
        )
        people = {}
        for name in "abc"[:annotators]:
            email = f"{name}@example.com"
            browser = await sign_in(audit_client, audit_db, email, Role(ready.id, "annotator"))
            people[await member_of(audit_db, ready.id, email)] = browser
        return Scene(audit_client, audit_db, migrated_engine, in_process, ready, people, outputs)

    return scene


def _judged(trial: Mapping[str, Any]) -> list[tuple[str, float | None, float | None]]:
    return [(each["status"], each["value"], each["std"]) for each in trial["agreement"]["outputs"]]


NONE = ("uncomputable", None, None)


@pytest.mark.parametrize(
    ("outputs", "judged", "counts", "single"),
    [
        ((LABEL,), [NONE], (0, 1), True),
        ((LABEL, LABELS), [NONE, NONE], (0, 2), True),
        ((SEQUENCE,), [NONE], (0, 0), True),
        ((TEXT,), [("not_measured", None, None)], (0, 0), False),
    ],
    ids=["single label", "single and multiple labels", "sequences", "free text"],
)
async def test_a_round_of_one_person_has_no_value_and_did_not_fail(
    make: Any,
    outputs: tuple[str, ...],
    judged: list[tuple[str, float | None, float | None]],
    counts: tuple[int, int],
    single: bool,
) -> None:
    """[03-03-S452] Scenario: 一位標記員的回合算不出 IAA."""
    scene = await make(*outputs)

    await scene.trial()

    data = await scene.overview()
    [trial] = data["rounds"]
    agreement = trial["agreement"]
    assert data["status"] == "waiting_iaa_confirmation"
    assert (trial["annotatorsPerItem"], trial["iaaStatus"]) == (1, "uncomputable")
    assert _judged(trial) == judged
    assert (agreement["metCount"], agreement["thresholdCount"]) == counts
    assert agreement["result"] == "undetermined"
    assert [
        (each["kind"], each["singleAnnotator"], each["canPublish"]) for each in data["publications"]
    ] == [("official_run", single, True), ("dry_run", single, True)]
    stored = (await scene.db.scalars(select(TaskTrialIaaResult))).one()
    assert "stand-in" not in str((stored.algorithm_version, stored.result_payload))


async def test_the_official_run_goes_to_the_one_person_and_the_task_is_completed(
    make: Any,
) -> None:
    """[03-03-S453][03-03-S455] (3) Scenario: 一位標記員試標之後開始正式標記, and the back end's
    half of completing it: with every unit settled the closure is accepted."""
    scene = await make(LABEL)
    await scene.trial()
    [own] = scene.people

    await published(scene.ready, official(1))

    assert (await stored_task(scene.db, scene.ready.id)).status == "official_run_in_progress"
    run = next(
        each
        for each in await stored_runs(scene.db, scene.ready.id)
        if each.run.run_type == "official_run"
    )
    assert list(run.assignees) == [own] * REST

    slots = await scene.slots(run)
    for slot in slots:
        await scene.submit(slot, [output(LABEL, VALUES[LABEL])], "official_run")
    response = await send_closure(scene.ready.leader, scene.ready.id, closure("completed"))
    body = assert_status(response, 400, "TASK_CLOSURE_INVALID")
    assert [error["code"] for error in body["errors"]] == ["reviews_not_final"]
    await scene.settle(slots)

    response = await send_closure(scene.ready.leader, scene.ready.id, closure("completed"))

    assert response.status_code == 201, response.text
    assert (await stored_task(scene.db, scene.ready.id)).status == "completed"


async def test_three_people_with_items_of_their_own_are_not_one(make: Any) -> None:
    """[03-03-S458] Scenario: 好幾位標記員時不說只有一位."""
    scene = await make(LABEL, annotators=3)

    run = await scene.trial()

    assert set(run.assignees) == set(scene.people)
    data = await scene.overview()
    [trial] = data["rounds"]
    assert (trial["annotatorsPerItem"], _judged(trial)) == (1, [NONE])
    assert trial["agreement"]["result"] == "undetermined"
    assert [(each["singleAnnotator"], each["canPublish"]) for each in data["publications"]] == [
        (False, True)
    ] * 2


@pytest.mark.parametrize(("people", "std"), [(2, None), (3, 0.0)])
async def test_two_and_three_people_still_get_a_value(
    make: Any, people: int, std: float | None
) -> None:
    """[03-03-S457] Scenario: 兩位以上的任務沒有變."""
    scene = await make(LABEL, minimum=people, annotators=people)

    await scene.trial()

    data = await scene.overview()
    [trial] = data["rounds"]
    assert (trial["annotatorsPerItem"], trial["iaaStatus"]) == (people, "computed")
    assert _judged(trial) == [("computed", 1.0, std)]
    assert trial["agreement"]["result"] == "passed"
    assert {each["singleAnnotator"] for each in data["publications"]} == {False}
