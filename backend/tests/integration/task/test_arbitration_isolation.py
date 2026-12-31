"""What nobody learns of a ruling (spec review-arbitration "別人看不出裁定"; Hard Rule 6).

Every review and ruling here goes through the real route. An annotator of a dry run is told the
same to the letter before and after a ruling, in the same order, and the two last tests of his
show that the comparison notices. Each side of a dispute, the reasons and the protected half of the
dataset carry a mark of their own, and every kind of person is looked through for all of them:
body, headers and logs, in both languages.
"""

import io
import logging
import uuid
from collections.abc import Callable, Iterator, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.models import Task
from app.modules.task.service import HistoryReader
from tests.factories.datasets import CANARIES, stored_items
from tests.factories.tasks import add_membership
from tests.support.annotation_list import TASKS, ok_data
from tests.support.annotation_writes import ACTIONS, output
from tests.support.annotator_told import LOCALES, Told, read_everything, rewritten
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.history import add_person, add_slot_on
from tests.support.leak_scan import audit_text, found_in, marked_file, said, secrets_of
from tests.support.review_floor import Floor, add_floor, put_on_roster
from tests.support.review_sending import TEXT, Sender, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import ARBITRATION, UNIT, Reviewer, as_reviewer, call
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

THEIRS, CORRECTED = "CANARY-theirs", "CANARY-corrected"
REVIEWED, WHY = "CANARY-review-reason", "CANARY-ruling-reason"


def _text(word: str) -> dict[str, Any]:
    return output(TEXT, {"text": word})


DISPUTE = {TEXT: {**_text(CORRECTED), "decision": "modify", "reason": REVIEWED}}


def _ruled(choice: str | None, **more: Any) -> dict[str, Any]:
    return ruled(TEXT, choice=choice, reason=WHY, **more)


async def _rule(who: Reviewer, unit: uuid.UUID, choice: str) -> None:
    ok_data(await who.ask(ARBITRATION, unit=unit, content=arbitration_body([_ruled(choice)])))


async def _disputed(
    client: httpx.AsyncClient, db: AsyncSession, *, slots: int, reviewers: int = 1, **more: Any
) -> tuple[Floor, Sender]:
    """Return a dry run whose first units are in dispute, and their reviewer; the last slot is
    left open, so the round goes on."""
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=reviewers, slots=slots, outputs=(TEXT,), **more
    )
    jia = await sender(client, floor, floor.reviewers[0])
    for unit in floor.slots[:-1]:
        ok_data(await floor.write(unit, _text(THEIRS)))
        await give_unit(db, unit, jia.who.member)
        await jia.sent(unit, DISPUTE)
    return floor, jia


# --- 標記員 -----------------------------------------------------------------------------


def _letter(response: httpx.Response) -> str:
    """Return a response but for the time and the number of the request itself."""
    body = response.json()
    return said(response).replace(body["timestamp"], "-").replace(body["traceId"], "-")


class _Kept(Told):
    """What he is told, to the letter: nothing else is left out."""

    def keep(self, response: httpx.Response) -> httpx.Response:
        self.whole.append(_letter(response))
        return response


async def _everything(floor: Floor, *units: uuid.UUID) -> list[str]:
    """Return all that an annotator is told of his items, and of the history of each."""
    told = _Kept()
    for locale in LOCALES:
        for unit in units:
            await read_everything(floor, unit, told, locale)
            for action in ACTIONS:
                refused = await floor.write(unit, _text("else"), action=action, locale=locale)
                assert refused.status_code == 409
                told.keep(refused)
    reader = HistoryReader(floor.db)
    member = floor.annotators[0].member
    viewer = await reader.viewer(floor.ready.id, await floor.user_of(member), "annotator")
    assert viewer is not None
    told.whole += [repr(await reader.timeline(viewer, unit)) for unit in units]
    told.whole.append(repr(await reader.activity(viewer, units)))
    await floor.db.commit()
    return told.whole


@pytest.fixture
def tampered(client: httpx.AsyncClient) -> Iterator[dict[str, int]]:
    """Let the question tell ``disputes`` once it is set; the product is left alone."""
    told: dict[str, int] = {}

    async def on_the_way(response: httpx.Response) -> None:
        path = response.request.url.path
        if told and "annotation-workspace-items/" in path and response.request.method == "GET":
            await response.aread()
            rewritten(response, lambda body: body["data"].update(told))

    client.event_hooks["response"].append(on_the_way)
    yield told


async def test_an_annotator_of_a_dry_run_is_told_the_same_after_a_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession, tampered: dict[str, int]
) -> None:
    """Scenario: 標記員在試標看不出裁定, with the counter-example that the comparison notices."""
    floor, _ = await _disputed(client, account_db, slots=3, arbiters=1)
    units = floor.slots[:2]
    arbiter = await as_reviewer(client, floor, floor.reviewers[-1])
    before = await _everything(floor, *units)
    assert all('"lock":"in_review"' in each for each in before if '"lock"' in each)
    assert any('"lock"' in each for each in before) and THEIRS in before[-3]

    for unit, choice in zip(units, ("neither", "reviewer"), strict=True):
        await _rule(arbiter, unit, choice)

        assert await _everything(floor, *units) == before

    for hidden in (CORRECTED, REVIEWED, WHY, str(arbiter.member), "finalized", "arbitrat"):
        assert hidden not in "".join(before)
    tampered["disputeCount"] = 0
    assert await _everything(floor, *units) != before


async def _cards(browser: Browser) -> list[Any]:
    return [
        ok_data(await browser.request("GET", TASKS, headers={"Accept-Language": locale}))
        for locale in LOCALES
    ]


@pytest.mark.parametrize("choice", ["neither", "annotator"])
async def test_his_cards_stay_where_they_are(
    client: httpx.AsyncClient, account_db: AsyncSession, choice: str
) -> None:
    """The same scenario, the order of the cards, whichever of his two tasks is ruled on; and a
    task that was touched would move, so the comparison notices."""
    db = account_db
    first, _ = await _disputed(client, db, slots=2, arbiters=1, name="a")
    second, other = await _disputed(client, db, slots=2, arbiters=1, name="b")
    annotator = first.annotators[0]
    his = await add_person(
        db, second.ready.id, "annotator", user_id=await first.user_of(annotator.member)
    )
    also = await add_slot_on(db, second.slots[0], his.membership_id)
    second.holders[also] = annotator
    ok_data(await second.write(also, _text(THEIRS)))
    await give_unit(db, also, other.who.member)
    await other.sent(also, DISPUTE)
    before = await _cards(annotator.browser)
    assert len(before[0]["items"]) == 2

    for floor, unit in ((first, first.slots[0]), (second, also), (second, second.slots[0])):
        arbiter = await as_reviewer(client, floor, floor.reviewers[-1])
        await _rule(arbiter, unit, choice)

        assert await _cards(annotator.browser) == before

    last = before[0]["items"][-1]["taskId"]
    touched = update(Task).where(Task.id == uuid.UUID(last))
    await db.execute(touched.values(updated_at=func.current_timestamp()))
    await db.commit()
    assert await _cards(annotator.browser) != before


# --- 記號 -------------------------------------------------------------------------------

MARKS = (THEIRS, CORRECTED, REVIEWED, WHY)


def _places(value: Any, mark: str, at: str = "") -> set[str]:
    """Return where in a body a mark is, without the numbers of lists."""
    if isinstance(value, dict):
        return {p for name, each in value.items() for p in _places(each, mark, f"{at}.{name}")}
    if isinstance(value, list):
        return {p for each in value for p in _places(each, mark, at)}
    return {at.lstrip(".")} if mark in str(value) else set()


type Seen = dict[str, set[str]]
"""Where somebody finds each mark, by the last part of the mark."""


ANSWER: Seen = {"theirs": {"data.answer.outputs.value.text"}}
"""What everybody who may open a unit has: the annotation."""
BOTH_SIDES: Seen = {
    "theirs": ANSWER["theirs"] | {"data.arbitration.items.annotator.value.text"},
    "corrected": {"data.arbitration.items.reviewer.value.text"},
    "review-reason": {"data.arbitration.items.reviewerReason"},
}
"""What whoever can rule on it now has."""
CARD: Seen = {
    "theirs": ANSWER["theirs"] | {"data.finalCard.conflicts.item.text"},
    "corrected": {"data.finalCard.results.value.text"},
}
"""What the card of a unit settled with the reviewer's answer has, without a reason."""


async def _look(who: Browser, floor: Floor, unit: uuid.UUID, everything: list[str]) -> Seen:
    """Open a unit and try to rule on it wrongly, in both languages; return where the marks are."""
    found: Seen = {}
    for locale in LOCALES:
        wrong = arbitration_body([_ruled(None)])
        for operation, body in ((UNIT, None), (ARBITRATION, wrong)):
            told = await call(
                who, floor.ready.id, operation, unit=unit, content=body, locale=locale
            )
            assert operation == UNIT or told.status_code in (400, 403, 404, 409), told.text
            everything.append(said(told))
            for mark in MARKS:
                for place in _places(told.json(), mark):
                    found.setdefault(mark.removeprefix("CANARY-"), set()).add(place)
                assert mark not in str(told.headers.multi_items())
    return found


async def _people(
    client: httpx.AsyncClient, floor: Floor, units: tuple[uuid.UUID, ...]
) -> Mapping[str, Browser]:
    """Return everybody who can ask for a unit of the floor."""
    db, task_id = floor.db, floor.ready.id
    first = floor.annotators[0]
    # Whoever annotated the units is an arbiter as well.
    account = await floor.user_of(first.member)
    judge = await add_membership(db, task_id=task_id, user_id=account, task_role="reviewer")
    await put_on_roster(floor, judge.id, arbitrates=True)
    _, *others = [await as_reviewer(client, floor, member) for member in floor.reviewers]
    reviewer, owing, arbiter, other_arbiter = others
    for unit in units:
        await owing.owes(unit)
    return {
        "arbiter": arbiter.browser,
        "other arbiter": other_arbiter.browser,
        "other reviewer": reviewer.browser,
        "arbiter who owes his own": owing.browser,
        "arbiter who annotated it": first.browser,
        "leader": floor.ready.leader,
        "nobody": await sign_in(client, db, "nobody@example.com"),
    }


async def test_marks_are_only_where_they_may_be(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 記號找不到."""
    db = account_db
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    floor, jia = await _disputed(
        client, db, slots=3, reviewers=2, arbiters=3, files=[marked_file()]
    )
    neither, settled = floor.slots[:2]
    people = {"reviewer": jia.who.browser} | await _people(client, floor, (neither, settled))
    everything: list[str] = []

    async def seen(unit: uuid.UUID) -> dict[str, Seen]:
        return {who: await _look(each, floor, unit, everything) for who, each in people.items()}

    disputed = await seen(neither)
    arbiter = people["arbiter"]
    for unit, choice in ((neither, "neither"), (settled, "reviewer")):
        for body in (arbitration_body([_ruled(choice)]),) * 2:
            told = await call(arbiter, floor.ready.id, ARBITRATION, unit=unit, content=body)
            assert told.status_code == 200
            everything.append(said(told))
    after, final = await seen(neither), await seen(settled)

    refused = dict.fromkeys(("arbiter who owes his own", "leader", "nobody"), {})
    others = ("other reviewer", "arbiter who annotated it")
    arbiters = ("arbiter", "other arbiter")
    own_review = ANSWER | {
        "corrected": {"data.review.outputs.value.text"},
        "review-reason": {"data.review.outputs.reason"},
    }
    assert disputed == refused | {"reviewer": own_review} | dict.fromkeys(others, ANSWER) | (
        dict.fromkeys(arbiters, BOTH_SIDES)
    )
    assert after == refused | {"reviewer": own_review} | dict.fromkeys(others + arbiters, ANSWER)
    assert final == refused | dict.fromkeys(("reviewer", *others, *arbiters), CARD)
    await _nothing_protected(floor, "".join(everything), log, caplog)


async def _nothing_protected(
    floor: Floor, told: str, log: io.StringIO, records: pytest.LogCaptureFixture
) -> None:
    """Assert that no answer or split was told, and that the logs and the audit hold no mark."""
    db = floor.db
    secrets = await secrets_of(db)
    version = (await db.get_one(Task, floor.ready.id)).dataset_version_id
    assert version is not None
    held = [f"{each.answer} {each.split}" for each in await stored_items(db, version)]
    assert held and all(CANARIES["answer"] in each for each in held)
    assert found_in(told, secrets) == []
    lines = "".join(f"{each.getMessage()} {each.args}" for each in records.records)
    logged = log.getvalue() + lines
    assert found_in(logged, secrets, hints=False) == []
    assert [mark for mark in MARKS if mark in logged + await audit_text(db)] == []
