"""What nobody learns of a resolution (spec exception-pool "別人看不出處置的內容"; Hard Rule 6).

Every review, ruling and resolution here goes through the real route. An annotator of a dry run is
told the same to the letter before and after one, and the comparison is shown to notice. Then the
reasons and the answer a project leader wrote carry a mark of their own, and every kind of person is
looked through for all of them: body, address, headers and logs, in both languages.
"""

import io
import logging
import uuid
from collections.abc import Callable, Mapping

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.service import HistoryReader
from tests.integration.task.test_arbitration_isolation import (
    THEIRS,
    _cards,
    _disputed,
    _everything,
    _places,
    _rule,
    tampered,
)
from tests.support.annotation_list import ok_data
from tests.support.annotator_told import LOCALES
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.exceptions import (
    FRAME,
    ITEM,
    ITEMS,
    RESOLUTION,
    Leader,
    call,
    leader_of,
    leave_open,
    resolution_body,
)
from tests.support.leak_scan import audit_text, said
from tests.support.review_floor import Floor
from tests.support.review_sending import TEXT, TWO
from tests.support.review_workspace import ARBITRATION, UNIT, UNITS, as_reviewer
from tests.support.review_workspace import call as review_call
from tests.support.ruling import Court, court
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

__all__ = ["tampered"]

ONES, OWNS = "CANARY-leader-reason", "CANARY-leader-answer"
"""Why he decided, and what he wrote himself."""


# --- 標記員 -----------------------------------------------------------------------------


async def test_an_annotator_of_a_dry_run_is_told_the_same_after_a_resolution(
    client: httpx.AsyncClient, account_db: AsyncSession, tampered: dict[str, int]
) -> None:
    """Scenario: 標記員在試標看不出處置: his list, the workspace, the history and what he is
    told when he sends again, and where the card of the task stands; with the counter-example."""
    floor, _ = await _disputed(client, account_db, slots=4, arbiters=1)
    units = floor.slots[:3]
    arbiter = await as_reviewer(client, floor, floor.reviewers[-1])
    for unit in units:
        await _rule(arbiter, unit, "neither")
    annotator, leader = floor.annotators[0].browser, leader_of(floor)
    before, cards = await _everything(floor, *units), await _cards(annotator)
    assert any('"lock":"in_review"' in each for each in before)

    for unit, action in zip(units, ("annotator", "reviewer", "exclude"), strict=True):
        await leader.decide(unit, 1, action, reason=ONES)

        assert await _everything(floor, *units) == before
        assert await _cards(annotator) == cards

    for hidden in (ONES, "finalized", "exception", "excluded"):
        assert hidden not in "".join(before)
    tampered["exceptionCount"] = 0
    assert await _everything(floor, *units) != before


async def test_in_the_official_run_he_is_only_told_that_it_is_settled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario, the other stage: the lock changes with the last exception and not with
    the first, and nothing else does."""
    where = await court(client, account_db, outputs=(TWO, TEXT), kind="official_run")
    [unit] = where.floor.slots
    dispute = {"decision": "bypass", "reason": "made up"}
    await where.jia.sent(unit, dict.fromkeys((TWO, TEXT), dispute))
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    told = [await where.floor.answer(unit)]
    for number in (1, 2):
        await leader.decide(unit, number, "exclude", reason=ONES)
        told.append(await where.floor.answer(unit))

    assert [each["lock"] for each in told] == ["in_review", "in_review", "finalized"]
    assert all({**each, "lock": None} == {**told[0], "lock": None} for each in told)


# --- 記號 -------------------------------------------------------------------------------

type Seen = dict[str, set[str]]
"""Where somebody finds each mark."""


async def _official(client: httpx.AsyncClient, db: AsyncSession) -> Court:
    """Return an official run with two units whose texts an arbiter took neither side of."""
    where = await court(client, db, outputs=(TWO, TEXT), kind="official_run", slots=2, reviewers=2)
    for unit in where.floor.slots:
        dispute = {"decision": "bypass", "reason": "made up"}
        await where.jia.sent(unit, dict.fromkeys((TWO, TEXT), dispute))
        told = await where.arbiter.unit(unit)
        items = [
            ruled(each["outputType"], each["itemKey"], "neither")
            for each in told["arbitration"]["items"]
        ]
        ok_data(
            await where.arbiter.ask(ARBITRATION, unit=unit, content=arbitration_body(items, "1"))
        )
    return where


async def _everybody(client: httpx.AsyncClient, where: Court) -> Mapping[str, Browser]:
    floor = where.floor
    other = await as_reviewer(client, floor, floor.reviewers[1])
    return {
        "annotator": floor.annotators[0].browser,
        "reviewer": where.jia.who.browser,
        "other reviewer": other.browser,
        "arbiter": where.arbiter.browser,
        "leader": floor.ready.leader,
        "nobody": await sign_in(client, floor.db, "nobody@example.com"),
    }


def _note(found: Seen, response: httpx.Response, everything: list[str]) -> None:
    """Keep where the marks are; none may be in an address or a header."""
    everything.append(said(response))
    for mark in (ONES, OWNS):
        assert mark not in f"{response.request.url} {response.headers.multi_items()}"
        for place in _places(response.json(), mark) if response.content else ():
            found.setdefault(mark, set()).add(place)


async def _look(
    who: Browser, floor: Floor, units: tuple[uuid.UUID, ...], items: list[str], told: list[str]
) -> Seen:
    """Ask for everything of the units that a reviewer or a leader can ask for, in both languages,
    and send what is refused."""
    found: Seen = {}
    task_id, kind = floor.ready.id, floor.kind
    for locale in LOCALES:
        how = {"runType": kind, "locale": locale}
        for unit in units:
            for operation in (UNIT, UNITS):
                _note(found, await review_call(who, task_id, operation, unit=unit, **how), told)
        for operation in (FRAME, ITEMS):
            _note(found, await call(who, task_id, operation, **how), told)
        for item in items:
            _note(found, await call(who, task_id, ITEM, item=item, **how), told)
            wrong = resolution_body("custom", 99, customAnswer={"value": {}, "bypassed": False})
            refused = await call(who, task_id, RESOLUTION, item=item, content=wrong, **how)
            assert refused.status_code in (403, 404, 409)
            _note(found, refused, told)
    return found


async def _history(floor: Floor, unit: uuid.UUID, leader: Leader) -> dict[str, set[str]]:
    """Return which marks each role reads in the record of a unit."""
    reader, found = HistoryReader(floor.db), {}
    accounts = {
        "annotator": await floor.user_of(floor.annotators[0].member),
        "reviewer": await floor.user_of(floor.reviewers[1]),
        "project_leader": await leader.user_id(),
    }
    for role, user in accounts.items():
        viewer = await reader.viewer(floor.ready.id, user, role)  # type: ignore[arg-type]
        assert viewer is not None
        rows = [
            f"{getattr(row, 'reason', '')} {getattr(row, 'snapshot', '')}"
            for row in await reader.timeline(viewer, unit)
        ]
        found[role] = {mark for mark in (ONES, OWNS) if mark in "".join(rows)}
    await floor.db.commit()
    return found


async def test_marks_are_only_where_they_may_be(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 處置的理由只有專案負責人看得到: one unit still has an exception and the other is
    settled; an answer of his own is a result, which the reviewers see and he does not."""
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    where = await _official(client, account_db)
    floor, leader = where.floor, leader_of(where.floor)
    people, ids = await _everybody(client, where), await leader.ids()
    waiting, settled = floor.slots
    told: list[str] = []
    texts = [each["exceptionId"] for each in await leader.rows() if each["outputType"] == TEXT]
    for item in texts:
        own = {"value": {"text": OWNS}, "bypassed": False}
        body = resolution_body("custom", 0, reason=ONES, customAnswer=own)
        for _ in range(2):
            sent = await leader.ask(RESOLUTION, item=item, content=body)
            assert sent.status_code == 200
            assert ONES not in said(sent) and OWNS not in said(sent)
    [_, last] = [each["exceptionId"] for each in await leader.rows()]
    await leader.resolve(last, "exclude", reason=ONES)

    seen = {who: await _look(each, floor, floor.slots, ids, told) for who, each in people.items()}

    results = {"data.ruling.items.value.value.text", "data.finalCard.results.value.text"}
    assert seen == {
        "annotator": {},
        "reviewer": {OWNS: results},
        "other reviewer": {OWNS: results},
        "arbiter": {OWNS: results},
        # Of the item that is still open, what was written for the other one.
        "leader": {OWNS: {"data.settledCustom.value.text"}},
        "nobody": {},
    }
    assert ONES not in "".join(told)
    assert await _history(floor, waiting, leader) == {
        "annotator": set(),
        "reviewer": set(),
        "project_leader": {ONES, OWNS},
    }
    assert (await _history(floor, settled, leader))["project_leader"] == set()
    logged = log.getvalue() + "".join(f"{e.getMessage()} {e.args}" for e in caplog.records)
    for mark in (ONES, OWNS, THEIRS):
        assert mark not in logged + await audit_text(account_db)
