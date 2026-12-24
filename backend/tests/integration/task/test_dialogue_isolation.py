"""What nobody can learn from answering a dialogue (Hard Rule 6; spec annotation-dialogue "對話串只
渲染輸入欄位").

Two worlds of dialogues differ in nothing but the split, the ground truth and what is personal;
whatever an annotator does with them has to answer the same, in the order it came. Then everything
that is not theirs is marked wherever a dialogue could hold it, and looked for in every answer,
every refusal and the log.
"""

import io
import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from tests.factories.datasets import SourceFile, source_file
from tests.support.annotation_list import ok_data
from tests.support.annotation_prefills import ENTITIES, TAGGING
from tests.support.annotation_refusals import refused_writes
from tests.support.annotation_workspace import FRAME, QUEUE, part_path
from tests.support.annotation_world import RECORDS, SPARE, World, annotation_world
from tests.support.annotation_writes import (
    ACTIONS,
    Action,
    Desk,
    output,
    send_write,
    served_at,
    write_body,
)
from tests.support.browser import Browser
from tests.support.dialogue import THREAD, mark, talk_desk
from tests.support.frozen_settings import default_fragments
from tests.support.leak_scan import forbidden_statement, said, sent_statements
from tests.support.workspace_answers import plain

pytestmark = pytest.mark.integration

ROLES = {"talk": "input", "ref": "evidence", "tags": "output"}
TALK: list[Any] = [
    {"no": "a1", "who": "Ann", "text": "Ann met Bob 😀 in Rome."},
    {"no": "a2", "who": "Bob", "text": "Where?", "to": "a1"},
    {"no": "a2", "text": ""},
]
CODES = (
    "segment_missing",
    "out_of_text",
    "text_mismatch",
    "overlap",
    "ANNOTATION_VERSION_CONFLICT",
    "ANNOTATION_ALREADY_SUBMITTED",
    "ANNOTATION_SUBMISSION_FINAL",
    "ANNOTATION_REQUEST_TOO_LARGE",
)
"""What the two worlds have to come to, or the comparison of the refusals says little."""
PLACED = {"start": 0, "end": 3, "label": "PER", "utterance": "a1"}
LOOSE = {"label": "target", "text": "Rome", "utterance": "a2"}


def _entity(text: str, start: int, utterance: int | None = 1) -> dict[str, Any]:
    return {"label": "target", **mark(text, start, utterance)}


def _answers() -> dict[str, list[dict[str, Any]]]:
    """Return one good answer and one for every refusal a place can have."""

    def both(*spans: dict[str, Any]) -> list[dict[str, Any]]:
        tagged = output(TAGGING, {"spans": [{"label": "PER", **mark("Bob", 8)}]})
        return [tagged, output(ENTITIES, {"spans": list(spans)})]

    return {
        "nothing": [output(TAGGING), output(ENTITIES)],
        "good": both(_entity("Ann", 0), _entity("Where?", 0, 2), {"label": "target", "text": "x"}),
        "no turn": both(_entity("Ann", 0, None)),
        "no such turn": both(_entity("Ann", 0, 9)),
        "too long": both(_entity("Where? No.", 0, 2)),
        "other words": both(_entity("Bob", 0)),
        "overlap": both(_entity("Ann met", 0), _entity("met", 4)),
        "another label": both({**_entity("Ann", 0), "label": "gone"}),
    }


# --- 兩個只差受保護內容的世界 -------------------------------------------------------------


def _records(*, with_test_set: bool) -> SourceFile:
    """Return the same dialogues beside protected values that differ in every record."""
    kind = "test" if with_test_set else "other"
    return source_file(
        [
            {
                "talk": [
                    *TALK,
                    {"no": str(number), "text": f"turn {number}", "x": f"CANARY-{kind}-{number}"},
                ],
                "ref": [PLACED | {"label": "target"}, LOOSE],
                "tags": [PLACED],
                "split": "test" if with_test_set and number % 3 == 0 else "train",
                "gold": f"CANARY-{kind}-{number}",
                "person": f"CANARY-{kind}-person-{number}",
            }
            for number in range(RECORDS + SPARE)
        ],
        public=["talk", "ref", "tags"],
        split=["split"],
        answer=["gold"],
        other=["person"],
        outcome="sensitive_fields_protected",
    )


CONFIG = {
    "outputs": [TAGGING, ENTITIES],
    "output_configs": default_fragments(TAGGING, ENTITIES),
    "field_role_map": ROLES,
    "thread_field_map": dict(THREAD),
    "prefill_fields": {ENTITIES: "ref"},
}
NOW = datetime(2026, 12, 23, 6, 5, tzinfo=UTC)
PEOPLE = ("annotator", "leader who annotates")
type Told = list[tuple[str, str]]


async def _visit(world: World, engine: AsyncEngine, person: str) -> Told:
    """Read everything, answer every item right and wrong, and return all that was told in order."""
    browser, task_id = world.people[person], world.task_id
    told: Told = []

    def keep(what: str, response: httpx.Response) -> httpx.Response:
        told.append((what, plain(response, task_id)))
        return response

    async def read(what: str, part: str, **params: Any) -> httpx.Response:
        query = {"runType": "dry_run", **params}
        return keep(what, await browser.request("GET", part_path(task_id, part), params=query))

    async def write(what: str, action: Action, answer: list[Any], revision: str) -> None:
        body = write_body(answer, revision)
        response = await send_write(browser, task_id, item, action, body)
        keep(f"{action}: {what} {item}", response)

    await read("frame", FRAME)
    await read("queue", QUEUE, limit=RECORDS)
    answers = _answers()
    # The same answer but for one entity, so that it is no repeat of what is stored.
    other = [answers["good"][0], output(ENTITIES, {"spans": [_entity("Rome", 17)]})]
    for item in await world.drawn():
        # The wrong ones come first: the first good one makes the revision out of date.
        question = ok_data(await read(f"untouched {item}", f"{QUEUE}/{item}"))
        for action in ACTIONS:
            unread = question["answer"]["revision"]
            for name, answer in reversed(answers.items()):
                await write(name, action, answer, unread)
            await write("the same again", action, answers["good"], unread)
            await write("another, out of date", action, other, unread)
            question = ok_data(await read(f"after {action} {item}", f"{QUEUE}/{item}"))
        await write("a draft after it", "draft", other, question["answer"]["revision"])
        await write("changed", "submission", other, question["answer"]["revision"])
        await read(f"at last {item}", f"{QUEUE}/{item}")
    for what, response in await refused_writes(world, engine, person, item, answers["good"]):
        keep(what, response)
    await read("queue at last", QUEUE, limit=RECORDS)
    return told


_VARIES = re.compile(
    r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}|durationMs=[\d.]+|\d{4}-\d\d-\d\dT[\d:.]+"
)
"""What of a log line is random or the time; its status and its counts are not."""


async def test_two_dialogues_that_differ_in_what_is_protected_answer_alike(
    app: FastAPI,
    matrix_db: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 只差受保護內容的兩份對話串: every answer and refusal, its size, and the log."""
    worlds: list[tuple[dict[str, Told], str]] = []
    caplog.set_level(logging.DEBUG)
    for with_test_set in (False, True):
        file = _records(with_test_set=with_test_set)
        async with annotation_world(app, matrix_db, file, config=CONFIG, worked=False) as world:
            log = capture_logs(app.state.settings)
            caplog.clear()
            with sent_statements(app.state.engine.sync_engine) as sent, served_at(app, lambda: NOW):
                told = {person: await _visit(world, matrix_db, person) for person in PEOPLE}
            tests = await world.test_items() & set(await world.drawn())
            assert bool(tests) is with_test_set
            assert not [each for each in sent if forbidden_statement(each)]
            messages = "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
            assert "CANARY" not in log.getvalue() + messages
            assert "Rome" not in log.getvalue() + messages
            worlds.append((told, log.getvalue()))

    (usual, usual_log), (told, its_log) = worlds
    assert told == usual
    assert _VARIES.sub("-", its_log) == _VARIES.sub("-", usual_log) != ""
    everything = [text for each in told.values() for _, text in each]
    assert {each[:3] for each in everything} == set("200 400 401 403 404 409 413 422".split())
    whole = "".join(everything)
    assert "CANARY" not in whole
    assert {code for code in CODES if code not in whole} == set()
    questions = [text for name, text in told["annotator"] if name.startswith("untouched")]
    assert all('"utterance":1' in each and '"turns":[{' in each for each in questions)
    # The comparison is worth something: one more turn for the items of the test set fails it.
    one_more = [
        (name, text.replace('"turns":[', '"turns":[{"text":"","speaker":null},'))
        if name.rsplit(" ", 1)[-1] in tests
        else (name, text)
        for name, text in told["annotator"]
    ]
    assert one_more != usual["annotator"]


# --- 每一個放得下的地方都帶記號 -----------------------------------------------------------


async def _ask_everything(desk: Desk, others: list[Browser]) -> list[httpx.Response]:
    """Read every part, answer rightly and wrongly, and ask as somebody without the role."""
    parts = [FRAME, QUEUE, *(f"{QUEUE}/{item}" for item in desk.items)]
    responses = [await desk.mine.ask(part) for part in parts]
    for action in ACTIONS:
        responses += [await desk.send(action, *answer) for answer in _answers().values()]
    responses += [await desk.mine.ask(part) for part in parts]
    for browser in others:
        for part in parts:
            path = part_path(desk.mine.task.id, part)
            responses.append(await browser.request("GET", path, params={"runType": "dry_run"}))
    return responses


@pytest.mark.parametrize("is_set", [True, False], ids=["with a dialogue", "with none set"])
@pytest.mark.parametrize("declared", ["ref", "talk"])
async def test_nothing_that_is_marked_gets_out_of_a_dialogue(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
    is_set: bool,
    declared: str,
) -> None:
    """Scenarios: 只渲染輸入欄位; 對話串一則一列; 宣告的欄位就是對話串欄位.

    Without dialogue settings the whole input is public and shown, so there its turns hold no mark.
    """
    hidden: list[Any] = [
        {
            **TALK[0],
            "CANARY-name": "CANARY-value",
            "source_note": {"CANARY-deep": ["CANARY-deeper"]},
            "label": "CANARY-label",
            "start": 0,
            "end": 3,
        },
        {"no": "a2", "who": {"CANARY-who": 1}, "text": "Where?", "to": "CANARY-nobody"},
        "CANARY-bare",
        ["CANARY-list"],
    ]
    if declared == "talk":
        # Every turn is an entity as well, so nothing but its being the dialogue keeps it back.
        hidden = [{**turn, "label": "CANARY-label"} for turn in hidden if isinstance(turn, dict)]
    talk = hidden if is_set else TALK
    record = {
        "talk": talk,
        "ref": [{**PLACED, "label": "target", "utterance": "a1"}, LOOSE],
        "CANARY-out": [{**PLACED, "label": "CANARY-out-label", "utterance": "CANARY-turn"}, "x"],
        "CANARY-unused": "CANARY-unused-value",
        "CANARY-gold": "CANARY-answer",
    }
    desk = await talk_desk(
        client,
        account_db,
        [record] * 2,
        TAGGING,
        ENTITIES,
        thread=THREAD if is_set else None,
        roles={"talk": "input", "ref": "evidence", "CANARY-out": "output"},
        answer=["CANARY-gold"],
        prefill_fields={ENTITIES: declared},
    )
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    with sent_statements(app.state.engine.sync_engine) as sent:
        responses = await _ask_everything(desk, [Browser(client)])

    assert {each.status_code for each in responses} >= {200, 400, 401}
    told = "\n".join(said(each) for each in responses)
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    assert "CANARY" not in told
    assert "source_note" not in told
    assert "CANARY" not in logged
    assert not [each for each in sent if forbidden_statement(each)]


async def test_a_number_that_is_not_found_is_like_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 預標記以發言編號寫屬於哪一則: not found, twice and not written are one answer."""
    told = []
    for number, written in enumerate(("CANARY-a9", "a2", None)):
        spans = [{**PLACED, "utterance": written}]
        desk = await talk_desk(
            client,
            account_db,
            [{"talk": TALK, "tags": spans}] * 2,
            TAGGING,
            roles={"talk": "input", "tags": "output"},
            email=f"a{number}@example.com",
        )
        told.append((await desk.mine.question(desk.items[0]))["prefills"])

    assert told[0] == told[1] == told[2]
    assert told[0][0]["value"]["value"][0]["utterance"] is None
