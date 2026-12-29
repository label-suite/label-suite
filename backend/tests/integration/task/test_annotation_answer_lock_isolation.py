"""What an annotator cannot learn from the lock of his answer (Hard Rule 6; spec
annotation-answer-lock "送出審核之前看不出有沒有人在審" and "鎖住時看不出審核的內容").

Annotators do the same with tasks that differ in one thing each, and are told the same. Only
identifiers and times are made the same before that, and nothing is sorted. The last tests show
that the comparison would notice.
"""

import io
import json
import logging
import re
import uuid
from collections.abc import Awaitable, Callable, Mapping
from datetime import timedelta
from itertools import product
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.work_states import RunType
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import add_membership
from tests.support.annotation_list import acting_path, ok_data, set_task
from tests.support.annotation_workspace import FRAME, QUEUE
from tests.support.annotation_writes import ACTIONS, label
from tests.support.history import Person, add_event
from tests.support.leak_scan import forbidden_statement, said, sent_statements
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import REVIEWED_AT, add_review_draft, give_unit, review_unit

pytestmark = pytest.mark.integration

LOCALES = ("zh-TW", "en")
_RANDOM = re.compile(r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}")
_TIME = re.compile(r"\d{4}-\d\d-\d\dT[\d:.]+Z")

type Change = Callable[[Floor, uuid.UUID], Awaitable[None]]


class Told:
    """Everything one annotator was told, whole and as it is compared."""

    def __init__(self) -> None:
        self.whole: list[str] = []

    def keep(self, response: httpx.Response) -> httpx.Response:
        self.whole.append(said(response))
        return response

    def alike(self) -> list[str]:
        """Return the answers without identifiers and times."""
        return [_TIME.sub("@", _RANDOM.sub("-", each)) for each in self.whole]


async def _read(floor: Floor, slot: uuid.UUID, told: Told, locale: str) -> None:
    """Open the item and everything else in which its state could show."""
    told.keep(await floor.question(slot, locale=locale))
    browser, task_id = floor.holders[slot].browser, floor.ready.id
    for part in (FRAME, QUEUE, "annotation-items", "annotation-task"):
        told.keep(
            await browser.request(
                "GET",
                acting_path(task_id, "annotator", part),
                params={"runType": floor.kind},
                headers={"Accept-Language": locale},
            )
        )
    told.keep(
        await browser.request(
            "GET", "/api/v1/annotation-tasks", headers={"Accept-Language": locale}
        )
    )


async def _visit(floor: Floor, slot: uuid.UUID, change: Change) -> Told:
    """Do everything there is to do with a submitted item once ``change`` was made to its unit."""
    told = Told()
    told.keep(await floor.question(slot))
    told.keep(await floor.write(slot, action="draft"))
    ok_data(told.keep(await floor.write(slot, label())))
    await change(floor, slot)
    for locale, name in zip(LOCALES, ("neutral", "negative"), strict=True):
        await _read(floor, slot, told, locale)
        for action in ACTIONS:
            told.keep(await floor.write(slot, label(name), action=action, locale=locale))
        told.keep(await floor.write(slot, label(), locale=locale))
        await _read(floor, slot, told, locale)
    return told


# --- 送出審核之前 -----------------------------------------------------------------------


async def _nothing(_floor: Floor, _slot: uuid.UUID) -> None:
    """Leave the unit as the submission has left it."""


async def _nobodys(floor: Floor, slot: uuid.UUID) -> None:
    await give_unit(floor.db, slot, None)


async def _somebody_elses(floor: Floor, slot: uuid.UUID) -> None:
    [holder] = {who for who in (await floor.units()).values() if who is not None}
    [other] = set(floor.reviewers) - {holder}
    await give_unit(floor.db, slot, other)


async def _with_a_draft(floor: Floor, slot: uuid.UUID) -> None:
    holder = (await floor.units())[slot]
    assert holder is not None
    await add_review_draft(floor.db, slot, holder, mark="CANARY-draft")


UNSENT: Mapping[str, tuple[int, Change]] = {
    "nobody reviews": (0, _nothing),
    "not assigned yet": (2, _nobodys),
    "assigned": (2, _nothing),
    "another reviewer": (2, _somebody_elses),
    "a draft of decisions": (2, _with_a_draft),
}
"""How many reviewers there are, and what happened to the unit."""


async def test_before_a_review_is_sent_nothing_shows_that_there_is_a_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 五種還沒送出審核的情況都相同."""
    told: dict[str, list[str]] = {}
    for number, (what, (reviewers, change)) in enumerate(UNSENT.items()):
        floor = await add_floor(
            client, account_db, kind="dry_run", reviewers=reviewers, slots=2, name=f"n{number}-"
        )
        seen = await _visit(floor, floor.slots[0], change)
        told[what] = seen.alike()
        everything = "".join(seen.whole)
        assert "CANARY" not in everything
        assert [who for who in floor.reviewers if str(who) in everything] == []

    assert all(each == told["nobody reviews"] for each in told.values())
    said_last = "".join(told["nobody reviews"])
    assert '"lock":null' in said_last
    assert '"lock":"' not in said_last


# --- 送出審核之後 -----------------------------------------------------------------------


DECIDED = {
    "outputs": [
        {
            "output_key": "single_label",
            "decision": "modify",
            "reason": "CANARY-reason",
            "value": {"paths": [["CANARY-corrected"]]},
        }
    ]
}


def _reviewed(who: int = 0, **how: Any) -> Change:
    async def change(floor: Floor, slot: uuid.UUID) -> None:
        reviewer = floor.reviewers[who]
        await review_unit(floor.db, slot, reviewer, **how)
        if "decided" in how:
            person = Person(await floor.user_of(reviewer), "CANARY-name", reviewer, "reviewer")
            await add_event(floor.db, slot, person, "modified", "review", at=REVIEWED_AT)

    return change


SENT: Mapping[str, Change] = {
    "in dispute": _reviewed(),
    "another reviewer": _reviewed(1),
    "three times": _reviewed(times=3),
    "at another time": _reviewed(at=REVIEWED_AT + timedelta(days=2, seconds=1)),
    "with reasons and corrections": _reviewed(decided=DECIDED),
    "settled": _reviewed(settled=True),
}
"""What an annotator of a dry run must not be able to tell apart."""


async def _told_of(
    client: httpx.AsyncClient, db: AsyncSession, name: str, change: Change
) -> tuple[Floor, Told]:
    """Return what the annotator of a task of the dry run is told after ``change``."""
    floor = await add_floor(client, db, kind="dry_run", reviewers=2, slots=2, name=name)
    return floor, await _visit(floor, floor.slots[0], change)


async def test_a_reviewed_answer_of_a_dry_run_says_the_same_whatever_was_decided(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 試標的審核內容怎麼不同都逐字相同."""
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    told: dict[str, list[str]] = {}
    for number, (what, change) in enumerate(SENT.items()):
        floor, seen = await _told_of(client, account_db, f"n{number}-", change)
        told[what] = seen.alike()
        everything = "".join(seen.whole)
        assert "CANARY" not in everything
        assert "2026-12-21T09" not in everything
        assert [who for who in floor.reviewers if str(who) in everything] == []

    assert all(each == told["in dispute"] for each in told.values())
    said_last = "".join(told["in dispute"])
    assert '"lock":"in_review"' in said_last
    assert "ANNOTATION_IN_REVIEW" in said_last
    assert "finalized" not in said_last.casefold()
    records = "\n".join(f"{each.getMessage()} {each.args}" for each in caplog.records)
    assert "CANARY" not in log.getvalue() + records


def _rewritten(response: httpx.Response, change: Callable[[dict[str, Any]], None]) -> None:
    """Let a response that was read say something else."""
    body = response.json()
    change(body)
    response._content = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()


async def _one_field_more(response: httpx.Response) -> None:
    """Say of a settled item that it is; the first task is the one in dispute."""
    if "annotation-workspace-items/" in response.url.path and response.request.method == "GET":
        _rewritten(response, lambda body: body["data"]["answer"].update(settled=True))


async def _when_it_was_reviewed(response: httpx.Response) -> None:
    """Say in the refusal on which day the review was sent."""
    if response.status_code == 409:
        _rewritten(response, lambda body: body.update(message=f"{body['message']} (12/23)"))


@pytest.mark.parametrize("give_away", [_one_field_more, _when_it_was_reviewed])
async def test_the_comparison_notices_what_must_not_be_told(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    give_away: Callable[[httpx.Response], Awaitable[None]],
) -> None:
    """Scenario: 比對真的抓得到差異. The product is left alone; what it says is changed later."""
    _, usual = await _told_of(client, account_db, "a", SENT["in dispute"])

    async def on_the_way(response: httpx.Response) -> None:
        await response.aread()
        await give_away(response)

    client.event_hooks["response"].append(on_the_way)
    _, told = await _told_of(client, account_db, "b", SENT["settled"])

    assert told.alike() != usual.alike()


# --- 受保護的內容 -----------------------------------------------------------------------


def _file(tests: range) -> SourceFile:
    """Return records with the same public text whose split and answers are not the same."""
    records = [
        {
            "text": f"text {number}",
            "split": "test" if number in tests else "train",
            "gold": f"CANARY-{len(tests)}-{number}",
        }
        for number in range(12)
    ]
    return source_file(records, public=["text"], split=["split"], answer=["gold"])


async def _every_refusal(floor: Floor) -> Told:
    """Come to each reason an answer is refused for, with everything read before each."""
    told = Told()
    disputed, settled, pending = floor.slots
    old = (await floor.answer(pending))["revision"]
    for slot in floor.slots:
        ok_data(told.keep(await floor.write(slot, label())))
    await review_unit(floor.db, disputed, floor.reviewers[0])
    await review_unit(floor.db, settled, floor.reviewers[0], settled=True)

    async def refused() -> None:
        for locale, slot, action in product(LOCALES, floor.slots, ACTIONS):
            await _read(floor, slot, told, locale)
            how: dict[str, Any] = {"action": action, "locale": locale}
            if slot == pending and action == "submission":
                # With the current revision this one would be taken.
                how["revision"] = old
            for name in ("gone", "neutral"):
                told.keep(await floor.write(slot, label(name), **how))

    await refused()
    user_id = await floor.user_of(floor.annotators[0].member)
    await add_membership(
        floor.db, task_id=floor.ready.id, user_id=user_id, task_role="project_leader"
    )
    await refused()
    await set_task(floor.db, floor.ready.id, status="completed")
    await refused()
    return told


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_lock_says_the_same_with_and_without_a_test_set(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, kind: RunType
) -> None:
    """Scenario: 只差受保護內容時也相同."""
    told: list[Told] = []
    with sent_statements(app.state.engine.sync_engine) as sent:
        for name, tests in (("a", range(0)), ("b", range(0, 12, 2))):
            floor = await add_floor(
                client, account_db, kind=kind, slots=3, name=name, files=[_file(tests)]
            )
            told.append(await _every_refusal(floor))

    assert told[0].alike() == told[1].alike()
    everything = "".join(told[1].whole)
    codes = {"IN_REVIEW", "ROUND_CLOSED", "SUBMISSION_FINAL", "ALREADY_SUBMITTED"}
    codes |= {"INVALID", "VERSION_CONFLICT"} | ({"FINALIZED"} if kind == "official_run" else set())
    assert set(re.findall(r"ANNOTATION_(\w+)", everything)) == codes
    assert "CANARY" not in everything
    assert [each for each in sent if forbidden_statement(each)] == []
