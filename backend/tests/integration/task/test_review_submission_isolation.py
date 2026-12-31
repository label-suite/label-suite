"""What nobody learns of a review that was sent (spec review-submission "別人看不出審核的內容";
Hard Rule 6).

Every review here goes through the real route. An annotator of a dry run cannot tell how his item
was reviewed, nobody but its author reads a decision of a unit in dispute, and a reviewer sends,
is refused and opens a settled unit in the same words with and without a test set. Only what is
random is made the same before anything is compared, and nothing is sorted. The last two tests
show that the comparisons notice.
"""

import io
import json
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from tests.support.annotation_list import TASKS, ok_data
from tests.support.annotation_world import World, annotation_world, world_records
from tests.support.annotation_writes import output
from tests.support.annotator_told import LOCALES, Change, Told, rewritten, visit
from tests.support.browser import Browser
from tests.support.history import add_person, add_slot_on
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import said
from tests.support.leak_scene import DOCUMENT
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import TEXT, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import (
    DRAFT,
    NOBODYS_UNIT,
    SUBMISSION,
    UNIT,
    as_reviewer,
    call,
    decision,
    draft_body,
    rename,
    review_body,
)
from tests.support.review_world import Asking, set_up_review, units_of_run

pytestmark = pytest.mark.integration

REASON, VALUE, NAME = "CANARY-reason", "CANARY-corrected", "CANARY-name"


def _text(word: str) -> dict[str, Any]:
    return output(TEXT, {"text": word})


CORRECTED = {**_text(VALUE), "decision": "modify", "reason": REASON}


# --- 標記員 -----------------------------------------------------------------------------


def _reviewed(who: int, *reviews: Mapping[str, Any]) -> Change:
    """Return the change that lets a reviewer with a telling name send these reviews."""

    async def change(floor: Floor, slot: uuid.UUID) -> None:
        member = floor.reviewers[who]
        await rename(floor.db, member, NAME)
        await give_unit(floor.db, slot, member)
        reviewer = await sender(floor.ready.leader.client, floor, member)
        for each in reviews:
            await reviewer.sent(slot, {TEXT: each})

    return change


BYPASS = {"decision": "bypass", "reason": "short"}
REVIEWS: Mapping[str, Change] = {
    "in dispute": _reviewed(0, BYPASS),
    "corrected by another": _reviewed(1, CORRECTED),
    "three times": _reviewed(0, BYPASS, CORRECTED, BYPASS),
    "accepted": _reviewed(0, {}),
    "accepted in the end": _reviewed(1, CORRECTED, {}),
}
"""What an annotator of a dry run must not be able to tell apart."""


async def _told_of(
    client: httpx.AsyncClient, db: AsyncSession, name: str, change: Change
) -> tuple[Floor, Told]:
    """Return what the annotator of a task of the dry run is told around ``change``."""
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=2, slots=2, name=name, outputs=(TEXT,)
    )
    return floor, await visit(floor, floor.slots[0], change, _text)


async def test_an_annotator_of_a_dry_run_cannot_tell_the_result(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 標記員在試標看不出結果."""
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    told: dict[str, list[str]] = {}
    for number, (what, change) in enumerate(REVIEWS.items()):
        floor, seen = await _told_of(client, account_db, f"n{number}-", change)
        told[what] = seen.alike()
        everything = "".join(seen.whole)
        assert "CANARY" not in everything
        assert [who for who in floor.reviewers if str(who) in everything] == []

    assert all(each == told["in dispute"] for each in told.values())
    assert '"lock":"in_review"' in "".join(told["in dispute"])
    assert "finalized" not in "".join(told["in dispute"]).casefold()
    records = "\n".join(f"{each.getMessage()} {each.args}" for each in caplog.records)
    assert REASON not in log.getvalue() + records
    assert VALUE not in log.getvalue() + records


@pytest.mark.parametrize("what", ["in dispute", "accepted"])
async def test_his_cards_stay_where_they_are(
    client: httpx.AsyncClient, account_db: AsyncSession, what: str
) -> None:
    """Scenario: 標記員在試標看不出結果, the order of the cards, whichever of two is reviewed."""
    db = account_db
    floors = [
        await add_floor(
            client, db, kind="dry_run", reviewers=2, slots=2, name=name, outputs=(TEXT,)
        )
        for name in ("a", "b")
    ]
    first, second = floors
    annotator = first.annotators[0]
    his = await add_person(
        db, second.ready.id, "annotator", user_id=await first.user_of(annotator.member)
    )
    also = await add_slot_on(db, second.slots[1], his.membership_id)
    second.holders[also] = annotator
    slots = [(first, first.slots[0]), (second, also)]
    for floor, slot in slots:
        ok_data(await floor.write(slot, _text("positive")))

    async def cards() -> list[Any]:
        return [
            ok_data(
                await annotator.browser.request("GET", TASKS, headers={"Accept-Language": locale})
            )
            for locale in LOCALES
        ]

    before = await cards()
    assert len(before[0]["items"]) == 2
    for floor, slot in slots:
        await REVIEWS[what](floor, slot)
        assert await cards() == before


# --- 其他人 -----------------------------------------------------------------------------


async def _reads(floor: Floor, browser: Browser, unit: uuid.UUID, annotator: str) -> dict[str, str]:
    """Send every read of the contract about a unit in both languages; return what was said.

    The calls are those of the leak scan. What it needs beyond the task and the unit names
    nothing, because it belongs to pages that are not about reviews.
    """
    nobody = uuid.uuid4()
    target = Target(
        db=floor.db,
        owner=floor.ready.leader,
        task_id=floor.ready.id,
        caller_email=annotator,
        roster=floor.reviewers[0],
        member=floor.reviewers[0],
        invitation=nobody,
        spare=nobody,
        item=await floor.item_of(unit),
        export=nobody,
        unit=unit,
    )
    told: dict[str, str] = {}
    for operation in operations(DOCUMENT):
        if operation.method != "GET":
            continue
        request = await CALLS[operation.id](target)
        request.get("params", {}).pop("search", None)
        for locale in LOCALES:
            response = await browser.request(
                "GET", operation.url(target), headers={"Accept-Language": locale}, **request
            )
            told[f"{operation.id} {locale}"] = said(response)
    return told


async def test_nobody_else_reads_a_decision_of_a_unit_in_dispute(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 別人的端點找不到爭議中的內容."""
    db = account_db
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=2, arbiters=1, slots=2, outputs=(TEXT,)
    )
    unit = floor.slots[0]
    ok_data(await floor.write(unit, _text("positive")))
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    jia, yi, arbiter = floor.reviewers
    await give_unit(db, unit, jia)
    author = await sender(client, floor, jia)
    await author.sent(unit, {TEXT: CORRECTED})
    others = {
        "another reviewer": (await as_reviewer(client, floor, yi)).browser,
        "the arbiter": (await as_reviewer(client, floor, arbiter)).browser,
        "the leader": floor.ready.leader,
        "the annotator": floor.annotators[0].browser,
    }
    succeeded: set[str] = set()
    for who, browser in others.items():
        told = await _reads(floor, browser, unit, "a0@example.com")
        seen = {asked.split()[0] for asked, text in told.items() if "CANARY" in text}
        # He can rule on it, so the unit shows him both sides, and nothing else does.
        assert seen == ({UNIT} if who == "the arbiter" else set()), who
        succeeded |= {asked.split()[0] for asked, text in told.items() if text[:3] == "200"}
        for locale in LOCALES:
            for operation, body in (
                (DRAFT, draft_body([decision(TEXT)])),
                (SUBMISSION, review_body([{**_text("x"), "decision": "accept", "reason": ""}])),
            ):
                tried = await call(
                    browser, floor.ready.id, operation, unit=unit, content=body, locale=locale
                )
                assert tried.status_code in (404, 409)
                assert "CANARY" not in said(tried)
        if who in ("another reviewer", "the arbiter"):
            read = ok_data(await call(browser, floor.ready.id, UNIT, unit=unit))
            assert (read["state"], read["review"]) == ("disputed", None)
            assert (read.pop("arbitration") is not None) is (who == "the arbiter")
            assert "CANARY" not in str(read)
            assert (read["draft"], read["finalCard"], read["route"]) == (None, None, None)

    assert {
        "getReviewWorkspaceUnit",
        "listReviewWorkspaceUnits",
        "listReviewUnits",
        "getReviewItem",
        "getAnnotationWorkspaceItem",
        "getTaskMemberOverview",
        "listAnnotationTasks",
    } <= succeeded
    # The one who sent it reads it, so there was something to find.
    assert REASON in json.dumps(await author.who.unit(unit))
    records = "\n".join(f"{each.getMessage()} {each.args}" for each in caplog.records)
    assert "CANARY" not in log.getvalue() + records


# --- 受保護的內容 -----------------------------------------------------------------------

CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
WHO = "reviewer"
TOO_LARGE = b" " * (5 * 1024 * 1024 + 1)


def _again(unit: Mapping[str, Any], **change: Any) -> list[dict[str, Any]]:
    """Return the answers of a unit as they are sent back, each with ``change``."""
    kept = ("outputType", "value", "bypassed", "bypassReason")
    accepted = {"decision": "accept", "reason": ""}
    return [
        {name: each[name] for name in kept} | accepted | change
        for each in unit["answer"]["outputs"]
    ]


async def _send_every_way(
    asking: Asking, slot: uuid.UUID, unit: Mapping[str, Any], locale: str
) -> bool:
    """Send a unit as it was read for every reason to refuse it, and settle it if it is his."""
    answered, version = unit["answer"]["revision"], int(unit["reviewRevision"] or 0)

    async def send(
        note: str, outputs: Any, *, answer: str = answered, review: int = version
    ) -> httpx.Response:
        body = review_body(outputs, answer, str(review))
        return await asking.ask(SUBMISSION, note=note, unit=slot, content=body, locale=locale)

    disputed = _again(unit, decision="bypass", reason="made up")
    await send("nothing decided", _again(unit, decision=None))
    await send("nothing corrected", _again(unit, decision="modify"))
    await send("another answer", _again(unit), answer="f" * 64)
    await send("another window", _again(unit), review=7)
    await send("another type", [{**_text("x"), "decision": "accept", "reason": ""}])
    if (await send("in dispute", disputed)).status_code != 200:
        return False
    await asking.ask(UNIT, note="in dispute", unit=slot, locale=locale)
    await send("sent again", disputed)
    accepted = await send("accepted", _again(unit), review=version + 1)
    assert accepted.json()["data"]["state"] == "finalized"
    await send("too late", _again(unit), review=version + 2)
    return True


async def _send_all(world: World, names: Mapping[str, str]) -> tuple[dict[str, str], set[str]]:
    """Send everything the reviewer can, be refused for every reason, and open what is settled.

    Returns:
        What he was told, and the items of the units he has settled.
    """
    asking = Asking(world, names, WHO)
    settled: set[str] = set()
    units = await units_of_run(world.db)
    for number, (slot, item, _) in enumerate(units):
        for locale in LOCALES:
            read = await asking.ask(UNIT, unit=slot, locale=locale)
        locale = LOCALES[number % 2]
        if read.status_code != 200:
            await asking.ask(SUBMISSION, unit=slot, locale=locale)
        elif await _send_every_way(asking, slot, read.json()["data"], locale):
            settled.add(str(item))
            for each in LOCALES:
                await asking.ask(UNIT, note="settled", unit=slot, locale=each)
    for locale in LOCALES:
        await asking.ask(SUBMISSION, unit=NOBODYS_UNIT, locale=locale)
        await asking.ask(SUBMISSION, unit="CANARY-ANSWER", locale=locale)
        await asking.ask(SUBMISSION, unit=units[0][0], content=TOO_LARGE, locale=locale)
    return asking.told, settled


type Tamper = Callable[[World], Awaitable[None]]


async def _in_two_worlds(
    app: FastAPI, engine: AsyncEngine, tamper: Tamper | None = None
) -> tuple[dict[str, str], dict[str, str]]:
    """Return what the reviewer is told without and with a test set, on the same public records."""
    told = []
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, engine, file, config=CONFIG) as world:
            names = await set_up_review(world)
            if tamper is not None:
                await tamper(world)
            said_here, settled = await _send_all(world, names)
            told.append(said_here)
            if with_test_set:
                tests = await world.test_items()
                assert 0 < len(tests & settled) < len(settled)
    plain, marked = told
    return plain, marked


async def test_a_reviewer_who_sends_cannot_tell_whether_there_is_a_test_set(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 只差受保護內容時逐字相同."""
    plain, marked = await _in_two_worlds(app, migrated_engine)

    assert marked == plain
    everything = "".join(marked.values())
    assert {each[:3] for each in marked.values()} == {"200", "400", "404", "409", "413", "422"}
    for code in (
        "REVIEW_INVALID",
        "REVIEW_ANSWER_CHANGED",
        "REVIEW_SUBMISSION_CONFLICT",
        "REVIEW_UNIT_NOT_REVIEWABLE",
        "REVIEW_OWN_ITEM_PENDING",
    ):
        assert code in everything
    assert '"finalCard":{' in everything
    for hidden in ("CANARY", "gold", "split", "train"):
        assert hidden not in everything


# --- 比對抓得到差異 ---------------------------------------------------------------------


async def test_a_number_of_disputes_for_the_annotator_is_noticed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 比對真的抓得到差異 (1). The product is left alone; what it says is changed."""
    disputes = 1

    async def on_the_way(response: httpx.Response) -> None:
        path = response.request.url.path
        if "annotation-workspace-items/" in path and response.request.method == "GET":
            await response.aread()
            rewritten(response, lambda body: body["data"].update(disputeCount=disputes))

    client.event_hooks["response"].append(on_the_way)
    _, disputed = await _told_of(client, account_db, "a", REVIEWS["in dispute"])
    disputes = 0
    _, accepted = await _told_of(client, account_db, "b", REVIEWS["accepted"])

    assert disputed.alike() != accepted.alike()


async def test_one_more_key_for_a_test_item_is_noticed(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 比對真的抓得到差異 (2)."""

    async def tamper(world: World) -> None:
        tests = await world.test_items()
        slots = {str(slot) for slot, item, _ in await units_of_run(world.db) if str(item) in tests}

        async def on_the_way(response: httpx.Response) -> None:
            sent = response.request.url.path.endswith("/review-submission")
            if sent and any(slot in response.request.url.path for slot in slots):
                await response.aread()
                rewritten(response, lambda body: body.update(note=None))

        world.http.event_hooks["response"].append(on_the_way)

    plain, marked = await _in_two_worlds(app, migrated_engine, tamper)

    assert marked != plain
    assert {asked.split()[0] for asked in plain if plain[asked] != marked[asked]} == {SUBMISSION}
