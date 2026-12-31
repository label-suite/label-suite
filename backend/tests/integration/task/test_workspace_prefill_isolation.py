"""What nobody can learn from a prefill (Hard Rule 6; spec annotation-prefill 「沒有預填時不說原因」
「預填看不出答案與測試集」).

Two worlds of ``tests/support/annotation_world.py`` differ in nothing but what is protected, and
two items of one world in nothing but which of them is a test item. What is said about them is
compared byte by byte, in the order it came. ``test_annotation_workspace_isolation.py`` does the
same for a task without a prefill.
"""

import io
import json
import logging
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.dataset.column_facts import ColumnFactsScan, stored_facts
from tests.factories.datasets import SourceFile
from tests.support.annotation_list import ok_data
from tests.support.annotation_prefills import (
    ENTITIES,
    LABEL,
    SPAN,
    TAGGING,
    bind_uncounted,
    prefilled,
    records_file,
    sent_queries,
)
from tests.support.annotation_workspace import FRAME, QUEUE, Workspace, part_path
from tests.support.annotation_world import RECORDS, SPARE, World, annotation_world
from tests.support.frozen_settings import default_fragments
from tests.support.workspace_answers import (
    Answers,
    plain,
    without_other_roles,
    workspace_answers,
)

pytestmark = pytest.mark.integration

ANNOTATORS = ("annotator", "leader who annotates")
WHOLE = RECORDS + SPARE


def _settings(roles: Mapping[str, str], *outputs: str, **more: Any) -> dict[str, Any]:
    return {
        "outputs": list(outputs),
        "output_configs": default_fragments(*outputs),
        "field_role_map": dict(roles),
        **more,
    }


_TWO = {"text": "input", "mood": "output", "marks": "output"}
TASKS: dict[str, tuple[dict[str, Any], set[str]]] = {
    "prefilled": (_settings(_TWO, LABEL, TAGGING), {LABEL, TAGGING}),
    "one is missing": (
        _settings({**_TWO, "mood": "", "gap": "output"}, LABEL, TAGGING),
        {TAGGING},
    ),
    "declared": (
        _settings(
            {"text": "input", "marks": "evidence", "mood": "output"},
            ENTITIES,
            LABEL,
            prefill_fields={ENTITIES: "marks"},
        ),
        {ENTITIES, LABEL},
    ),
}
"""Three tasks over the same file, and which of their output types are prefilled."""


def _file(*, marked: bool, without_answer: Sequence[int] = ()) -> SourceFile:
    """Return the same public records; the protected columns are the same but not their values.

    Only the last record has no ``gap``. ``marked`` puts every third record in the test set.
    """
    return records_file(
        [
            {
                "text": f"公開的文字 {row}",
                "mood": "positive" if row % 2 else "negative",
                "marks": [] if row % 4 == 0 else [SPAN],
                "gap": None if row == WHOLE - 1 else "x",
                "split": "test" if marked and row % 3 == 0 else "train",
                "gold": None if row in without_answer else f"CANARY-ANSWER-{marked}-{row}",
                "person": [f"CANARY-PERSON-{row}"] if marked else "CANARY-NOBODY",
            }
            for row in range(WHOLE)
        ],
        split=["split"],
        answer=["gold"],
        other=["person"],
    )


async def _questions(world: World) -> dict[str, list[dict[str, Any]]]:
    """Return the prefills of every item of the annotator, as they came."""
    found = {}
    for item in await world.drawn():
        response = await world.people["annotator"].request(
            "GET", part_path(world.task_id, f"{QUEUE}/{item}"), params={"runType": "dry_run"}
        )
        found[item] = ok_data(response)["prefills"]
    return found


@pytest.mark.parametrize("task", TASKS)
async def test_datasets_that_differ_in_what_is_protected_read_alike(
    app: FastAPI, migrated_engine: AsyncEngine, task: str
) -> None:
    """Scenarios: 只差受保護內容的兩份資料集; 比對真的抓得到 (one more key);
    每一筆的幾種預填相同."""
    config, wanted = TASKS[task]
    async with annotation_world(app, migrated_engine, _file(marked=False), config=config) as world:
        usual = {person: await workspace_answers(world, person) for person in ANNOTATORS}
        assert await world.test_items() == set()
    async with annotation_world(app, migrated_engine, _file(marked=True), config=config) as world:
        told = {person: await workspace_answers(world, person) for person in ANNOTATORS}
        prefills = await _questions(world)
        tests = await world.test_items()

    assert told == usual
    leader, annotator = (without_other_roles(told[person]) for person in ANNOTATORS[::-1])
    assert leader == annotator
    assert 0 < len(tests & set(prefills)) < len(prefills) == RECORDS
    assert [{each["outputType"] for each in found} for found in prefills.values()] == [
        wanted
    ] * RECORDS
    everything = "".join(told["annotator"].values())
    assert '"prefills":[{' in everything
    assert "CANARY" not in everything
    assert _with_one_more_key(told["annotator"], tests) != usual["annotator"]


def _with_one_more_key(told: Answers, tests: set[str]) -> Answers:
    """Return the answers as if only the prefills of a test item had another key."""
    return {
        name: text.replace('"outputType":', '"note":null,"outputType":')
        if any(f"/{item} " in name for item in tests)
        else text
        for name, text in told.items()
    }


def _facts_that_count_the_answer(file: SourceFile) -> dict[str, Any]:
    """Return wrong facts: a record without an answer counts as one without a mood."""
    scan = ColumnFactsScan(file.classification.public)
    for record in json.loads(file.content):
        if record["gold"] is None:
            record["mood"] = None
        scan.add(list(record), list(record.values()))
    return stored_facts(scan.result())


@pytest.mark.parametrize("wrong", [False, True], ids=["as it is", "counting the answer"])
async def test_counting_a_protected_column_would_show(
    app: FastAPI, migrated_engine: AsyncEngine, wrong: bool
) -> None:
    """Scenario: 比對真的抓得到: facts that look at a protected column give it away."""
    config, _ = TASKS["prefilled"]
    answers = []
    for missing in ((), (1,)):
        file = _file(marked=True, without_answer=missing)
        facts = _facts_that_count_the_answer(file) if wrong else None
        async with annotation_world(
            app, migrated_engine, file, config=config, facts=facts
        ) as world:
            answers.append(await workspace_answers(world, "annotator"))

    assert (answers[0] != answers[1]) is wrong


async def test_empty_lists_of_a_test_item_and_another_are_the_same(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 每一筆的幾種預填相同, the empty ones."""
    file = records_file(
        [
            {"text": "t", "marks": [SPAN] if row % 4 == 0 else [], "split": split, "gold": row}
            for row, split in enumerate(["test", "train", "train"] * (WHOLE // 3))
        ],
        split=["split"],
        answer=["gold"],
    )
    config = _settings({"text": "input", "marks": "output"}, TAGGING)
    async with annotation_world(app, migrated_engine, file, config=config) as world:
        prefills, tests = await _questions(world), await world.test_items()

    empty = {
        item: json.dumps(found)
        for item, found in prefills.items()
        if found[0]["value"]["shape"] == "empty"
    }
    assert empty.keys() & tests
    assert empty.keys() - tests
    assert len(empty) < len(prefills)
    assert set(empty.values()) == {
        json.dumps([{"outputType": TAGGING, "value": {"shape": "empty", "value": []}}])
    }


# --- 不說原因 ---------------------------------------------------------------------------

LABELLED = {"text": "input", "y": "output"}
MARKED = {"text": "input", "marks": "output", "fits": "output"}
GOOD = {"text": "t", "y": "a"}
FITS = {"text": "t", "marks": [SPAN], "fits": [SPAN]}

type Variant = tuple[Sequence[SourceFile], Sequence[str], Mapping[str, str], Mapping[str, Any]]


def _of(
    records: Sequence[Mapping[str, Any]],
    outputs: Sequence[str] = (LABEL,),
    roles: Mapping[str, str] = LABELLED,
    **more: Any,
) -> Variant:
    return [records_file(records)], outputs, roles, more


DECLARES = {"prefill_fields": {ENTITIES: "marks"}}
REASONS: dict[str, Variant] = {
    "no output column": _of([GOOD] * 2, roles={"text": "input"}),
    "another shape": _of([{"text": "t", "y": 1}] * 2),
    "only empty lists": _of([{"text": "t", "y": []}] * 2),
    "two shapes": _of([GOOD, {"text": "t", "y": 1}]),
    "a label that is no text": _of([{"text": "t", "y": [1]}] * 2, ["multi_label"]),
    "no key": _of([GOOD, {"text": "t"}]),
    "null": _of([GOOD, {"text": "t", "y": None}]),
    "an empty text": _of([GOOD, {"text": "t", "y": ""}]),
    "one column, two types": _of([GOOD] * 2, [LABEL, "free_text"]),
    "two columns, one type": _of([{**GOOD, "z": "b"}] * 2, roles={**LABELLED, "z": "output"}),
    "declared, an output": _of([FITS] * 2, [ENTITIES], MARKED, **DECLARES),
    "declared, no role": _of([FITS] * 2, [ENTITIES], {**MARKED, "marks": ""}, **DECLARES),
    "declared, no such column": _of(
        [{"text": "t", "fits": [SPAN]}] * 2, [ENTITIES], {"text": "input"}, **DECLARES
    ),
    "incomplete settings": _of([GOOD] * 2, output_configs={}),
    "declared, protected": (
        [records_file([FITS] * 2, other=["marks"])],
        [ENTITIES],
        {"text": "input", "fits": "output"},
        DECLARES,
    ),
}
"""Every way to have no prefill that a file can show, each with the same question."""


@dataclass(frozen=True)
class Read:
    """One read of a question, with what differs between any two made the same.

    Attributes:
        said: The status, the headers and the text.
        body: The raw answer.
        queries: The statements sent for it, without their parameters.
        rows: How many rows each query of them returns.
    """

    said: str
    body: bytes
    queries: tuple[str, ...]
    rows: tuple[int, ...]


async def _read(app: FastAPI, db: AsyncSession, mine: Workspace, item: object) -> Read:
    with sent_queries(app) as sent:
        response = await mine.ask(f"{QUEUE}/{item}")
    assert response.status_code == 200, response.text
    body, envelope = response.content, response.json()
    revision = envelope["data"]["answer"]["revision"]
    for value in (str(item), envelope["timestamp"], envelope["traceId"], revision):
        body = body.replace(value.encode(), b"-" * len(value))
    # The two with new files are published anew for them, so theirs is another cycle.
    cycle = f'"cycleNo":{envelope["data"]["cycleNo"]},'
    assert body.count(cycle.encode()) == 1
    body = body.replace(cycle.encode(), b'"cycleNo":-,')
    connection = await db.connection()
    rows = []
    for query, parameters in sent:
        if query.lstrip().startswith("SELECT"):
            result = await connection.exec_driver_sql(query, parameters)
            rows.append(len(result.all()))
    await db.rollback()
    said = plain(response, mine.task.id).replace(str(item), "-").replace(cycle, '"cycleNo":-,')
    return Read(said, body, tuple(query for query, _ in sent), tuple(rows))


async def test_without_a_prefill_nothing_says_why(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 沒有預填的回應都相同, for a text: the answer, the way to it and the rows."""
    found = {}
    for number, (reason, (files, outputs, roles, more)) in enumerate(REASONS.items()):
        mine = await prefilled(
            client, account_db, files, outputs, roles, email=f"a{number}@example.com", **more
        )
        found[reason] = await _read(app, account_db, mine, mine.task.items[0])
    for number in (0, 1):
        made = [records_file([GOOD] * 2)] * (1 + number)
        mine = await prefilled(
            client, account_db, made, [LABEL], LABELLED, email=f"b{number}@example.com"
        )
        await bind_uncounted(account_db, mine, made)
        [first, *_] = (await mine.queue())["items"]
        found[f"{number} new files"] = await _read(app, account_db, mine, first["datasetItemId"])

    usual = found["no output column"]
    assert '"prefills":[]' in usual.said
    assert sum("public_column_facts" in query for query in usual.queries) == 1
    # One row per source file is read of the facts, and this is the one with two files.
    two_files = found.pop("1 new files")
    assert replace(two_files, rows=usual.rows) == usual
    assert sum(two_files.rows) == sum(usual.rows) + 1
    assert {reason for reason, each in found.items() if each != usual} == set()


async def test_an_input_of_objects_without_a_declaration_does_not_say_so(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 沒有預填的回應都相同, for a list of objects."""
    record = {"talk": [{"text": "hi"}], "marks": [SPAN]}
    told = []
    for number, roles in enumerate(({"talk": "input"}, {"talk": "input", "marks": "output"})):
        mine = await prefilled(
            client, account_db, [record] * 2, [ENTITIES], roles, email=f"a{number}@example.com"
        )
        told.append(await _read(app, account_db, mine, mine.task.items[0]))

    assert '"prefills":[]' in told[0].said
    assert told[0] == told[1]


# --- 記號 -------------------------------------------------------------------------------


async def test_a_column_without_a_role_and_protected_ones_are_nowhere(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[04-02-S147] Scenarios: 非輸出用途的欄位被剝除; 受保護的資料不在預填裡 (the prefills of
    spec 03-02)."""
    record = {
        "text": "t",
        "mood": "positive",
        "CANARY-solution": "CANARY-public-answer",
        "CANARY-gold": "CANARY-answer",
        "CANARY-split": "test",
        "CANARY-person": "CANARY-name",
    }
    file = records_file(
        [record] * 3, answer=["CANARY-gold"], split=["CANARY-split"], other=["CANARY-person"]
    )
    roles = {"text": "input", "mood": "output"}
    mine = await prefilled(client, account_db, [file], [LABEL], roles)
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    with sent_queries(app) as sent:
        responses = [
            await mine.ask(part) for part in (FRAME, *(f"{QUEUE}/{i}" for i in mine.task.items))
        ]

    assert [each["outputType"] for each in responses[1].json()["data"]["prefills"]] == [LABEL]
    told = "".join(f"{each.headers.multi_items()} {each.text}" for each in responses)
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    for text in (told, logged, repr(sent)):
        assert "CANARY" not in text
    assert set(responses[1].json()["data"]) == {
        "datasetItemId",
        "fields",
        "prefills",
        "answer",
        "cycleNo",
        "roundNo",
    }
