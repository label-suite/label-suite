"""What the agreement reads, stores, writes to the log and tells anybody (iaa-computing 8.1; Hard
Rule 6).

Spec ``iaa-measures`` 「各標籤與各維度的值存下來而不給任何角色」 and 「計算碰不到答案，紀錄不含
內容」. The results come from answers, through the shipped measures. The labels and dimensions of
the tasks are called ``CANARY-``. Every search is tried on a sample first that holds what it looks
for.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import (
    TaskAnnotationAssignment,
    TaskMembership,
    TaskTrialRound,
)
from tests.conftest import make_test_database_settings
from tests.factories.datasets import CANARIES, SourceFile, source_file
from tests.support.browser import Browser
from tests.support.iaa import ResultState, add_job, round_state, run_task, worker_app
from tests.support.iaa_answers import (
    AnsweredRound,
    Sent,
    add_answered_round,
    computed,
    scores,
)
from tests.support.iaa_leaks import held, identifiers, numbers
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import said
from tests.support.leak_scene import DOCUMENT, target_of
from tests.support.protected_tables import triggers_lifted
from tests.support.publications import ReadyTask, add_team, overview_path
from tests.support.search_texts import prepare_search_texts
from tests.support.task_list import Role, sign_in, user_id_of

pytestmark = pytest.mark.integration

SINGLE, SEVERAL, SCORED = "single_label", "multi_label", "multi_dimension"
LABELS = tuple(f"CANARY-LABEL-{name}" for name in "xyz")
DIMENSIONS = tuple(f"CANARY-DIMENSION-{name}" for name in ("first", "second"))
TEXT = "CANARY-TEXT 0123456789"

INTERNAL = (
    *("rare_label", "no_variation", "too_few_annotators"),
    *("nominal-alpha/1", "label-set-alpha/1", "icc-2-1-henderson/1"),
    *("positive_count", "positiveCount", "annotator_count", "annotatorCount"),
    *("uncomputable_reason", "uncomputableReason", '"targets"', "algorithm"),
)
"""What no response names, whoever asks: reasons, algorithms and the details of a result."""

TOLD = {"outputType", "name", "status", "value", "std", "threshold", "met"}
"""The fields an output type has in the overview."""


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


# --- 一個有稀有標籤與「無法計算」的維度的回合 -------------------------------------------


def _labels(*names: str) -> dict[str, Any]:
    return {"paths": [[f"CANARY-LABEL-{name}"] for name in names]}


async def _detailed_round(db: AsyncSession) -> AnsweredRound:
    """Write a round of three output types: one label is rare, one dimension never varies."""
    several = (("x", "x", "x"), ("x", "y", "xy"), ("y", "y", "y"), ("yz", "y", "x"))
    given = ((1, 2), (1, 5), (5, 4), None)
    answers = [
        {
            person: Sent(
                {
                    SINGLE: _labels("x" if number < 2 else labels[at][0]),
                    SEVERAL: _labels(*labels[at]),
                    SCORED: None
                    if row is None or at == 2
                    else scores(**dict(zip(DIMENSIONS, (row[at], 3), strict=True))),
                }
            )
            for at, person in enumerate("abc")
        }
        for number, (labels, row) in enumerate(zip(several, given, strict=True))
    ]
    options = [{"id": name, "name": name, "color": None, "children": []} for name in LABELS]
    return await add_answered_round(
        db,
        answers,
        outputs=(SINGLE, SEVERAL, SCORED),
        settings={
            SINGLE: {"label_options": options},
            SEVERAL: {"label_options": options},
            SCORED: {
                "dimensions": [{"name": name, "min": 1, "max": 5, "step": 1} for name in DIMENSIONS]
            },
        },
        records=[{"text": TEXT}] * 4,
        config={"categories": ["single", "scoring"]},
    )


async def _result(worker: LabelSuiteCelery, db: AsyncSession, made: AnsweredRound) -> ResultState:
    state = await computed(worker, db, made)
    assert state.status == "done", state.jobs
    assert state.result is not None
    return state.result


def _details(result: ResultState) -> list[str]:
    """Return the values of the single labels and dimensions, after checking they are there."""
    entries = {entry["output_key"]: entry for entry in result.outputs}
    targets = [target for entry in entries.values() for target in entry["targets"]]
    assert {target["uncomputable_reason"] for target in targets} == {
        None,
        "rare_label",
        "no_variation",
    }
    main = numbers([entry["value"] for entry in entries.values()])
    found = [value for value in numbers([t["value"] for t in targets]) if value not in main]
    assert len(found) >= 2
    return found


async def test_a_leader_and_a_reviewer_read_no_detail(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 負責人與審核員讀不到細部的值."""
    made = await _detailed_round(account_db)
    result = await _result(worker, account_db, made)
    secrets = [*INTERNAL, *_details(result), "CANARY-"]
    # The search finds each of them in what is stored.
    assert set(held(json.dumps(result.payload), secrets)) >= {
        *("rare_label", "no_variation", "positive_count", "annotator_count", '"targets"'),
        *("label-set-alpha/1", "CANARY-", *_details(result)),
    }

    for role in ("project_leader", "reviewer"):
        reader = await sign_in(
            client, account_db, f"{role}@example.com", Role(made.case.task_id, role)
        )
        response = await reader.request("GET", overview_path(made.case.task_id))

        assert response.status_code == 200, response.text
        [trial] = response.json()["data"]["rounds"]
        outputs = trial["agreement"]["outputs"]
        assert [output["value"] for output in outputs] == [
            entry["value"] for entry in result.outputs
        ]
        assert all(set(output) == TOLD for output in outputs)
        assert held(said(response), secrets) == []


# --- 標記員 -----------------------------------------------------------------------------


def _fields(body: Any, prefix: str = "") -> Iterator[str]:
    if isinstance(body, dict):
        for name, child in body.items():
            yield f"{prefix}.{name}"
            yield from _fields(child, f"{prefix}.{name}")
    elif isinstance(body, list):
        for child in body:
            yield from _fields(child, f"{prefix}[]")


type Seen = dict[str, tuple[int, frozenset[str]]]


async def _call(caller: Browser, name: str, target: Target) -> httpx.Response:
    [operation] = [each for each in operations(DOCUMENT) if each.id == name]
    request = await CALLS[name](target)
    return await caller.request(operation.method, operation.url(target), **request)


async def _read_everything(annotator: Browser, target: Target) -> tuple[Seen, str]:
    """Read every operation; return each status with its fields, and all that was said."""
    seen: Seen = {}
    told: list[str] = []
    for operation in operations(DOCUMENT):
        if operation.method != "GET":
            continue
        response = await _call(annotator, operation.id, target)
        body = response.json() if "json" in response.headers.get("content-type", "") else None
        seen[operation.id] = (response.status_code, frozenset(_fields(body)))
        told.append(said(response))
    return seen, "\n".join(told)


async def test_an_annotator_reads_nothing_of_the_agreement(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 標記員讀不到任何一致性的內容, with every operation of the contract."""
    made = await _detailed_round(account_db)
    task_id = made.case.task_id
    owner = await sign_in(client, account_db, "owner@example.com", Role(task_id, "project_leader"))
    team, roster = await add_team(account_db, task_id, annotators=3, reviewers=1, arbiters=1)
    annotator = await sign_in(client, account_db, "me@example.com", Role(task_id, "annotator"))
    await _take_over(account_db, made, "me@example.com")
    await prepare_search_texts(account_db, task_id)
    target = await target_of(account_db, ReadyTask(task_id, owner, team, roster), "me@example.com")
    before, _ = await _read_everything(annotator, target)

    result = await _result(worker, account_db, made)

    after, told = await _read_everything(annotator, target)
    assert after == before
    assert after["getTaskOverview"][0] == 403
    pages = ("listTasks", "getAnnotationTask", "listAnnotationItems", "getAnnotationWorkspace")
    assert {after[name][0] for name in (*pages, "getAnnotationWorkspaceItem")} == {200}
    values = numbers([entry[key] for entry in result.outputs for key in ("value", "std")])
    secrets = [*INTERNAL, *_details(result), *values, "iaaStatus", '"agreement"']
    assert held(told, secrets) == []

    for name in CALLS:
        if name not in after:
            assert held(said(await _call(annotator, name, target)), secrets) == [], name

    # The same search finds what the overview tells the project leader.
    overview = said(await owner.request("GET", overview_path(task_id)))
    assert set(held(overview, secrets)) >= {*values, "iaaStatus", '"agreement"'}


async def _take_over(db: AsyncSession, made: AnsweredRound, email: str) -> None:
    """Give the slots of one annotator of the round to the account, so that it has a list."""
    member = await db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == made.case.task_id,
            TaskMembership.user_id == await user_id_of(db, email),
        )
    )
    slot = TaskAnnotationAssignment
    await db.execute(
        update(slot)
        .where(slot.assignee_membership_id == made.annotators["a"].membership_id)
        .values(assignee_membership_id=member)
    )
    await db.commit()


# --- 存下的結果 -------------------------------------------------------------------------


async def test_a_result_points_at_nobody_and_quotes_nothing(
    account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 存下的結果不指出樣本與人."""
    made = await _detailed_round(account_db)
    secrets = [*await identifiers(account_db, made), "CANARY-TEXT", "0123456789"]
    assert held(f"{made.items[0]} {made.records[0, 'a'].hex} {TEXT}", secrets) == [
        str(made.items[0]),
        made.records[0, "a"].hex,
        "CANARY-TEXT",
        "0123456789",
    ]

    result = await _result(worker, account_db, made)

    stored = json.dumps([result.payload, result.algorithm_version, result.input_digest])
    assert held(stored, secrets) == []
    targets = [target for entry in result.outputs for target in entry["targets"]]
    names = {tuple(t["path"]) if "path" in t else (t["dimension"],) for t in targets}
    assert names == {(name,) for name in (*LABELS, *DIMENSIONS)}


# --- 標準答案 ---------------------------------------------------------------------------


def _with_protected_columns(rows: int) -> SourceFile:
    """Return records with an answer, a split and another protected value."""
    columns = {kind: CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")}
    records = [
        {
            "text": TEXT,
            columns["answer"]: "CANARY-LABEL-x",
            columns["split"]: "train",
            columns["other"]: CANARIES["other"],
        }
        for _ in range(rows)
    ]
    return source_file(
        records,
        public=["text"],
        answer=[columns["answer"]],
        split=[columns["split"]],
        other=[columns["other"]],
        outcome="sensitive_fields_protected",
    )


async def test_another_ground_truth_changes_nothing(
    account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 標準答案改變時結果不變."""
    answers = [
        {name: Sent({SINGLE: _labels(label)}) for name, label in zip("abc", item, strict=True)}
        for item in ("xxx", "yyx", "yyy")
    ]
    made = await add_answered_round(
        account_db,
        answers,
        settings={SINGLE: {"label_options": [{"name": name} for name in LABELS]}},
        records=_with_protected_columns(4),
    )
    first = await _result(worker, account_db, made)

    await _replace_the_truth(account_db, made)
    run_task(worker, await add_job(account_db, made.case, attempt=2))
    second = (await round_state(account_db, made.case)).result

    assert first.outputs[0]["status"] == "computed"
    assert second is not None
    assert (second.payload, second.input_digest) == (first.payload, first.input_digest)
    assert held(json.dumps(second.payload), ["CANARY-"]) == []


async def _replace_the_truth(db: AsyncSession, made: AnsweredRound) -> None:
    """Change every protected value of the items, which the product never does, and wait again."""
    changed = {
        "declared_split": "test",
        "hidden_answer": {"CANARY-NEW-COLUMN": "CANARY-LABEL-y"},
        "protected_payload": {"CANARY-NEW-OTHER": "CANARY-NEW"},
    }
    async with triggers_lifted(await db.connection(), "dataset_item_private"):
        written = await db.execute(
            update(DatasetItemPrivate)
            .where(DatasetItemPrivate.dataset_item_id.in_(made.items))
            .values(**changed)
        )
    assert written.rowcount == len(made.items)  # type: ignore[attr-defined]
    await db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == made.case.trial_round_id)
        .values(iaa_computation_status="pending")
    )
    await db.commit()
