"""What computing the agreement writes to the log (iaa-computing 8.1; Hard Rule 6).

Spec ``iaa-measures`` 「計算碰不到答案，紀錄不含內容」, Scenario 紀錄不含任何內容. Texts, answers,
labels and dimensions hold ``CANARY-``. Each output type goes through the Celery task four times:
computed, without a value, failed and computed again after the stand-in.
"""

import io
from collections.abc import Callable, Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.core.config import Settings
from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.models import (
    AnnotationRecord,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import IaaComputationService, selector_for
from app.modules.task.tasks import REQUEUE_STAND_IN_IAA_ROUNDS_TASK
from tests.conftest import make_test_database_settings
from tests.support.iaa import add_job, round_state, run_task, worker_app
from tests.support.iaa_answers import (
    AnsweredRound,
    Sent,
    add_answered_round,
    scores,
    spans,
)
from tests.support.iaa_leaks import held, identifiers, numbers
from tests.support.mail import PublishSpy, worker_settings

pytestmark = pytest.mark.integration

SINGLE, SEVERAL, SCORED = "single_label", "multi_label", "multi_dimension"
LABELS = tuple(f"CANARY-LABEL-{name}" for name in "xyz")
DIMENSIONS = tuple(f"CANARY-DIMENSION-{name}" for name in ("first", "second"))
TEXT = "CANARY-TEXT 0123456789"


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _labels(*names: str) -> dict[str, Any]:
    return {"paths": [[f"CANARY-LABEL-{name}"] for name in names]}


def _triples(first: str, second: str) -> dict[str, Any]:
    ends = {"subject": {"text": first}, "relation": {"text": "of"}, "object": {"text": second}}
    return {"triples": [{**ends, "type": "CANARY-LABEL-x"}]}


def _colours(*names: str) -> list[dict[str, str]]:
    return [{"name": name, "color": "#10B981"} for name in names]


def _marks(start: int) -> dict[str, Any]:
    return spans((0, 5, LABELS[0]), (start, start + 2, LABELS[1]))


KINDS: Mapping[str, tuple[dict[str, Any], tuple[Any, ...]]] = {
    SINGLE: (
        {"label_options": [{"name": name} for name in LABELS]},
        (_labels("x"), _labels("x"), _labels("y")),
    ),
    SEVERAL: (
        {"label_options": [{"name": name} for name in LABELS]},
        (_labels("x", "y"), _labels("x", "y"), _labels("y")),
    ),
    "single_dimension": (
        {"dimension_name": DIMENSIONS[0], "min": 0, "max": 10},
        tuple(scores(**{DIMENSIONS[0]: score}) for score in (3, 4, 9)),
    ),
    SCORED: (
        {"dimensions": [{"name": name, "min": 0, "max": 10, "step": 1} for name in DIMENSIONS]},
        tuple(scores(**dict.fromkeys(DIMENSIONS, score)) for score in (3, 4, 9)),
    ),
    "sequence_tagging": ({"entities": _colours(*LABELS)}, tuple(map(_marks, (6, 6, 9)))),
    "entity_recognition": ({"entities": _colours(*LABELS)}, tuple(map(_marks, (6, 6, 9)))),
    "relation_identification": (
        {"relation_types": [{"name": name} for name in LABELS]},
        (_triples("CANARY-a", "b"), _triples("CANARY-a", "b"), _triples("CANARY-a", "c")),
    ),
}
"""For each output type its settings and what three annotators may answer."""


async def _round_of(db: AsyncSession, kind: str, people: str) -> AnsweredRound:
    """Write a round of four items about which the annotators disagree in part."""
    settings, (one, two, other) = KINDS[kind]
    items = ((one, two, other), (other, other, one)) * 2
    answers = [
        {name: Sent({kind: value}) for name, value in zip(people, item, strict=False)}
        for item in items
    ]
    return await add_answered_round(
        db, answers, outputs=(kind,), settings={kind: settings}, records=[{"text": TEXT}] * 4
    )


def test_every_output_type_with_a_measure_is_among_them() -> None:
    measured = {key for key in OUTPUT_TYPE_CATALOG.keys() if OUTPUT_TYPE_CATALOG.iaa_metric(key)}

    assert set(KINDS) == measured


@pytest.mark.parametrize("kind", KINDS)
async def test_nothing_of_a_computation_is_logged(
    app: FastAPI,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capture_logs: Callable[[Settings], io.StringIO],
    kind: str,
) -> None:
    """Scenario: 紀錄不含任何內容: computed, without a value, failed and computed again."""
    db = account_db
    agreed, alone, broken, old = [
        await _round_of(db, kind, people) for people in ("abc", "a", "abc", "abc")
    ]
    await _break_an_answer(db, broken)
    with worker_app(make_test_database_settings(tmp_path), stand_in=True) as before:
        run_task(before, await add_job(db, old.case))
    log = capture_logs(app.state.settings)

    jobs = [await add_job(db, made.case) for made in (agreed, alone, broken)]
    for job in jobs:
        run_task(worker, job)
    PublishSpy().install(monkeypatch)
    worker.tasks[REQUEUE_STAND_IN_IAA_ROUNDS_TASK].apply(throw=True)
    again = (await round_state(db, old.case)).jobs[-1].id
    run_task(worker, again)

    rounds = (agreed, alone, broken, old)
    states = [await round_state(db, made.case) for made in rounds]
    entries = [state.result and state.result.outputs[0] for state in states]
    assert [state.status for state in states] == ["done", "done", "failed", "done"]
    assert [entry and entry["status"] for entry in entries] == [
        *("computed", "uncomputable", None, "computed")
    ]
    assert states[2].job.failure_code == "internal_error"
    logged = log.getvalue()
    for job in (*jobs, again):
        assert f"iaaJob={job}" in logged
    assert "outcome=failed" in logged
    assert "iaaRecompute queued=1 complete=true" in logged
    values = numbers([entry[key] for entry in entries if entry for key in ("value", "std")])
    assert values
    pointers = [each for made in rounds for each in await identifiers(db, made)]
    secrets = ["CANARY-", "0123456789", *values, *pointers]
    sample = f"{logged} {values[0]} {TEXT} {old.items[0]}"
    assert len(held(sample, secrets)) == 4
    assert held(logged, secrets) == []


async def _break_an_answer(db: AsyncSession, made: AnsweredRound) -> None:
    """Store an answer nobody could have sent, whose reading fails."""
    [output] = (await db.get_one(AnnotationRecord, made.records[0, "a"])).answer_payload["outputs"]
    broken = {**output, "value": {"CANARY-broken": ["CANARY-broken"]}}
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.id == made.records[0, "a"])
        .values(answer_payload={"outputs": [broken]})
    )
    await db.commit()


@pytest.mark.parametrize("kind", KINDS)
async def test_the_error_of_a_computation_says_a_code_alone(
    account_db: AsyncSession, worker: LabelSuiteCelery, tmp_path: Path, kind: str
) -> None:
    """Scenario: 紀錄不含任何內容, the error as whoever catches it sees it."""
    made = await _round_of(account_db, kind, "abc")
    await _break_an_answer(account_db, made)
    job = await add_job(account_db, made.case)

    with worker_session(worker) as session, pytest.raises(PermanentIaaError) as caught:
        IaaComputationService(session, selector_for(worker_settings(tmp_path))).run(job, "m")

    assert (caught.value.reason, held(repr(caught.value), ["CANARY-"])) == ("internal_error", [])
    assert held(str(caught.value), ["CANARY-"]) == []
