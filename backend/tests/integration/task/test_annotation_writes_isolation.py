"""What nobody can learn from saving, submitting and reading back (Hard Rule 6; spec
annotation-submission "寫入與讀回看不出答案與測試集").

Two worlds of ``tests/support/annotation_world.py`` differ in nothing but a test set, and two items
of one world in nothing but which of them is a test item. Everything an annotator can do with them
is done and every answer kept, in the order it came: nothing here sorts before it compares.
"""

import io
import json
import logging
import re
import uuid
from collections.abc import AsyncIterator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import Settings
from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from tests.factories.datasets import SourceFile, source_file
from tests.support.annotation_list import ok_data, set_task
from tests.support.annotation_workspace import QUEUE, part_path
from tests.support.annotation_world import RECORDS, SPARE, World, annotation_world, world_records
from tests.support.annotation_writes import (
    ACTIONS,
    NOBODYS,
    Action,
    output,
    put,
    send_write,
    served_at,
    write_body,
    write_path,
)
from tests.support.leak_scan import forbidden_statement, sent_statements
from tests.support.task_list import set_task_cell
from tests.support.workspace_answers import plain

pytestmark = pytest.mark.integration

WROTE = "WROTE-"
"""Every label, reason and wrong label an annotator sends here begins with it."""
CONFIG: dict[str, Any] = {
    "field_role_map": {"text": "input"},
    "output_configs": {
        "single_label": {
            "label_options": [
                {"name": f"{WROTE}good", "color": "#10B981"},
                {"name": f"{WROTE}other", "color": "#EC4899"},
            ],
            "allow_bypass": True,
        }
    },
}
NOW = datetime(2026, 12, 23, 6, 5, tzinfo=UTC)
PEOPLE = ("annotator", "leader who annotates")


def _label(name: str) -> dict[str, Any]:
    return output("single_label", {"paths": [[f"{WROTE}{name}"]]})


@dataclass
class Visit:
    """One person who does everything there is to do, and all he is told."""

    world: World
    person: str
    told: list[tuple[str, str]] = field(default_factory=list)

    def _keep(self, what: str, response: httpx.Response) -> httpx.Response:
        self.told.append((what, plain(response, self.world.task_id)))
        return response

    async def read(self, item: str, what: str) -> dict[str, Any]:
        """Read the question with his own answer."""
        response = await self.world.people[self.person].request(
            "GET", part_path(self.world.task_id, f"{QUEUE}/{item}"), params={"runType": "dry_run"}
        )
        return ok_data(self._keep(f"{what} {item}", response))

    async def write(
        self, item: str, action: Action, what: str, answer: dict[str, Any], revision: str
    ) -> httpx.Response:
        """Send an answer to the item."""
        response = await send_write(
            self.world.people[self.person],
            self.world.task_id,
            item,
            action,
            write_body([answer], revision),
        )
        return self._keep(f"{action}: {what} {item}", response)

    async def work_on(self, item: str) -> None:
        """Do one item from nothing to a changed submission, with every refusal on the way."""
        unread = (await self.read(item, "untouched"))["answer"]["revision"]
        for action in ACTIONS:
            await self.write(item, action, "a wrong label", _label("gone"), unread)
            await self.write(item, action, "no one's revision", _label("gone"), NOBODYS)
        await self.write(item, "submission", "nothing", output("single_label"), unread)
        await self.write(item, "draft", "good", _label("good"), unread)
        await self.write(item, "draft", "good again", _label("good"), unread)
        await self.write(item, "draft", "other, out of date", _label("other"), unread)
        revision = (await self.read(item, "a draft"))["answer"]["revision"]
        bypassed = output("single_label", bypassed=True, reason=f"{WROTE}reason")
        await self.write(item, "submission", "bypassed", bypassed, revision)
        await self.write(item, "submission", "bypassed again", bypassed, revision)
        revision = (await self.read(item, "submitted"))["answer"]["revision"]
        await self.write(item, "draft", "after it", _label("good"), revision)
        await self.write(item, "submission", "changed", _label("other"), revision)
        await self.write(item, "submission", "out of date", _label("good"), revision)
        await self.read(item, "at last")

    async def refusals(self, engine: AsyncEngine, item: str) -> None:
        """Come to every refusal that does not depend on the item."""
        browser, task_id = self.world.people[self.person], self.world.task_id
        for action in ACTIONS:
            path = write_path(task_id, item, action)
            nowhere = write_path(task_id, uuid.UUID(int=1317), action)
            large = b" " * (ANNOTATION_REQUEST_MAX_BYTES + 1)
            self._keep(f"{action}: forged", await put(browser, path, b"{}", csrf=False))
            self._keep(f"{action}: too large", await put(browser, path, large))
            self._keep(f"{action}: unreadable", await put(browser, path, b"{"))
            good = json.dumps(write_body([_label("good")]))
            self._keep(f"{action}: nowhere", await put(browser, nowhere, good))
        await set_task(self.world.db, task_id, status="waiting_iaa_confirmation")
        for action in ACTIONS:
            revision = (await self.read(item, "the round is over"))["answer"]["revision"]
            await self.write(item, action, "the round is over", _label("good"), revision)
        await set_task(self.world.db, task_id, status="dry_run_in_progress")
        await set_task_cell(engine, "annotator", "annotation.annotate", False)
        for action in ACTIONS:
            await self.write(item, action, "the cell is off", _label("good"), NOBODYS)
        await set_task_cell(engine, "annotator", "annotation.annotate", True)


async def _visit(app: FastAPI, world: World, engine: AsyncEngine, person: str) -> Visit:
    visit = Visit(world, person)
    with served_at(app, lambda: NOW):
        for item in await world.drawn():
            await visit.work_on(item)
        await visit.refusals(engine, (await world.drawn())[0])
    return visit


@asynccontextmanager
async def _world(app: FastAPI, engine: AsyncEngine, file: SourceFile) -> AsyncIterator[World]:
    async with annotation_world(app, engine, file, config=CONFIG, worked=False) as world:
        yield world


def _with_one_more_key(told: list[tuple[str, str]], tests: set[str]) -> list[tuple[str, str]]:
    """Return the answers as if only those about a test item had another key."""
    return [
        (
            what,
            said.replace('"revision":', '"note":null,"revision":') if _is_of(what, tests) else said,
        )
        for what, said in told
    ]


def _split_first(told: list[tuple[str, str]], tests: set[str]) -> list[tuple[str, str]]:
    """Return the answers as if the split were looked at before whose item it is."""
    wrong = next(said for what, said in told if "a wrong label" in what)
    return [
        (what, wrong if "no one's revision" in what and _is_of(what, tests) else said)
        for what, said in told
    ]


def _is_of(what: str, tests: set[str]) -> bool:
    return what.rsplit(" ", 1)[-1] in tests


async def test_an_annotator_writes_and_reads_the_same_with_and_without_a_test_set(
    app: FastAPI,
    matrix_db: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[05-03-S22] Scenarios: 標記員讀不到答案; 比對真的抓得到差異."""
    async with _world(app, matrix_db, world_records(with_test_set=False)) as plain_world:
        usual = {
            person: (await _visit(app, plain_world, matrix_db, person)).told for person in PEOPLE
        }
    async with _world(app, matrix_db, world_records(with_test_set=True)) as marked:
        log = capture_logs(app.state.settings)
        caplog.set_level(logging.DEBUG)
        tests = await marked.test_items()
        drawn = await marked.drawn()
        told: Mapping[str, list[tuple[str, str]]] = {}
        with sent_statements(app.state.engine.sync_engine) as sent:
            told = {
                person: (await _visit(app, marked, matrix_db, person)).told for person in PEOPLE
            }

    assert told == usual
    assert 0 < len(tests & set(drawn)) < RECORDS
    for person, refused in (("annotator", "VERSION_CONFLICT"), (PEOPLE[1], "SUBMISSION_FINAL")):
        last = [said for what, said in told[person] if "submission: out of date" in what]
        assert len(last) == RECORDS
        assert all(f"ANNOTATION_{refused}" in said for said in last)
    everything = "".join(said for each in told.values() for _, said in each)
    assert {said[:3] for each in told.values() for _, said in each} == {
        "200",
        "400",
        "403",
        "404",
        "409",
        "413",
        "422",
    }
    assert "CANARY" not in everything
    assert [each for each in sent if forbidden_statement(each)] == []
    assert any("INSERT INTO annotation_record" in each for each in sent)
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    assert WROTE in everything
    assert WROTE not in logged
    assert "CANARY" not in logged
    # The comparison is worth something: each of these gives the test set away and fails it.
    assert _with_one_more_key(told["annotator"], tests) != usual["annotator"]
    assert _split_first(told["annotator"], tests) != usual["annotator"]


def _twins() -> SourceFile:
    return source_file(
        [
            {
                "text": "一樣的文字",
                "split": "test" if number % 3 == 0 else "train",
                "gold": f"CANARY-ANSWER-{number}",
            }
            for number in range(RECORDS + SPARE)
        ],
        public=["text"],
        split=["split"],
        answer=["gold"],
    )


async def test_two_items_that_differ_in_what_is_protected_answer_alike(
    app: FastAPI, matrix_db: AsyncEngine
) -> None:
    """Scenario: 同一個任務裡只差受保護內容的兩筆, untouched, as a draft and submitted."""
    async with _world(app, matrix_db, _twins()) as world:
        tests, drawn = await world.test_items(), await world.drawn()
        visit = Visit(world, "annotator")
        with served_at(app, lambda: NOW):
            for item in drawn:
                await visit.work_on(item)

    assert 0 < len(tests & set(drawn)) < RECORDS
    by_item = {
        item: [
            # The next item is another one for each, and the last one has none.
            (what.replace(item, "-"), _without_next(said.replace(item, "-")))
            for what, said in visit.told
            if what.endswith(item)
        ]
        for item in drawn
    }
    usual = by_item[drawn[0]]
    assert len(usual) > 10
    assert all(each == usual for each in by_item.values())
    given_away = _with_one_more_key(visit.told, tests)
    assert [said for what, said in given_away if _is_of(what, tests)] != [
        said for what, said in visit.told if _is_of(what, tests)
    ]


_NEXT = re.compile(r"\('content-length', '\d+'\), |\"nextItemId\":(?:null|\"[0-9a-f-]+\")")


def _without_next(said: str) -> str:
    """Return an answer without the next item and the length that depends on it."""
    return _NEXT.sub("", said)
