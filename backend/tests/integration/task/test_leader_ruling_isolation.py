"""What nobody learns of a project leader's ruling (spec leader-rulings "別人看得到的不多不少",
"讀得到裁定要的而且沒有多的"; Hard Rule 6).

Every review and ruling here goes through the real route. An annotator of a dry run is told the
same to the letter before and after one, and the comparison is shown to notice. Each side, the
reasons and the protected half of the dataset carry a mark of their own, and every kind of person is
looked through for all of them: body, address, headers and logs, in both languages. Two tasks that
differ in nothing but a test set are told alike.
"""

import io
import logging
import uuid
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.account.models import User
from app.modules.task.models.rulings import AnnotationArbitrationVote as VOTE
from app.modules.task.service import HistoryReader
from tests.factories.tasks import add_membership
from tests.integration.task.test_arbitration_isolation import (
    CORRECTED,
    REVIEWED,
    THEIRS,
    WHY,
    _cards,
    _disputed,
    _everything,
    _nothing_protected,
    _places,
    _ruled,
    tampered,
)
from tests.support.annotation_list import member_of
from tests.support.annotation_world import World, annotation_world, world_records
from tests.support.annotator_told import LOCALES
from tests.support.arbitration import arbitration_body
from tests.support.browser import Browser
from tests.support.history import add_slot_on
from tests.support.leader_rulings import (
    NOBODYS_UNIT,
    POOL,
    RULE,
    RULINGS,
    UNIT,
    Ruler,
    call,
    let_arbitrate,
    ruler_of,
)
from tests.support.leak_scan import marked_file, said
from tests.support.review_floor import Floor
from tests.support.review_workspace import UNIT as REVIEW_UNIT
from tests.support.review_workspace import as_reviewer
from tests.support.review_workspace import call as review_call
from tests.support.review_world import Asking, open_to_the_leader, set_up_review, units_of_run
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

__all__ = ["tampered"]

NEITHER = "neither"
MARKS = {THEIRS: "theirs", CORRECTED: "corrected", REVIEWED: "review", WHY: "why"}


async def _ruler(floor: Floor) -> Ruler:
    """Let nobody arbitrate; return the project leader, who then can."""
    await let_arbitrate(floor)
    return ruler_of(floor)


async def _rule(ruler: Ruler, unit: uuid.UUID, choice: str) -> httpx.Response:
    sent = await ruler.ask(RULE, unit=unit, content=arbitration_body([_ruled(choice)]))
    assert sent.status_code == 200, sent.text
    return sent


# --- 標記員 -----------------------------------------------------------------------------


async def test_an_annotator_of_a_dry_run_is_told_the_same_after_a_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession, tampered: dict[str, int]
) -> None:
    """Scenario: 裁定的內容只到該到的地方, the annotator: his list, the workspace, the history,
    what he is told when he sends again and where his cards stand; with the counter-example."""
    floor, _ = await _disputed(client, account_db, slots=4, arbiters=1)
    units, ruler = floor.slots[:3], await _ruler(floor)
    annotator = floor.annotators[0].browser
    before, cards = await _everything(floor, *units), await _cards(annotator)
    assert any('"lock":"in_review"' in each for each in before)

    for unit, choice in zip(units, ("annotator", "reviewer", NEITHER), strict=True):
        await _rule(ruler, unit, choice)

        assert await _everything(floor, *units) == before
        assert await _cards(annotator) == cards

    for hidden in (WHY, CORRECTED, REVIEWED, "finalized", "leader", "arbitrat"):
        assert hidden not in "".join(before)
    tampered["disputeCount"] = 0
    assert await _everything(floor, *units) != before


# --- 記號 -------------------------------------------------------------------------------

type Seen = dict[str, set[str]]
"""Where somebody finds each mark."""


async def _look(who: Browser, floor: Floor, units: tuple[uuid.UUID, ...], told: list[str]) -> Seen:
    """Ask for the units as a leader and as a reviewer, in both languages, and send what is
    refused; return where the marks are. None may be in an address or a header."""
    found: Seen = {}
    task_id, wrong = floor.ready.id, arbitration_body([_ruled(None)], "99")
    for locale in LOCALES:
        answers = [await call(who, task_id, each, locale=locale) for each in (RULINGS, POOL)]
        for unit in units:
            answers += [
                await call(who, task_id, UNIT, unit=unit, locale=locale),
                await call(who, task_id, RULE, unit=unit, content=wrong, locale=locale),
                await review_call(who, task_id, REVIEW_UNIT, unit=unit, locale=locale),
            ]
            assert not answers[-2].is_success
        for response in answers:
            told.append(said(response))
            for mark, name in MARKS.items():
                assert mark not in f"{response.request.url} {response.headers.multi_items()}"
                for place in _places(response.json(), mark):
                    found.setdefault(name, set()).add(place)
    return found


async def _people(
    client: httpx.AsyncClient, floor: Floor, units: tuple[uuid.UUID, ...]
) -> Mapping[str, Browser]:
    """Return everybody who can ask; the last leader still has to annotate the items himself."""
    db, task_id = floor.db, floor.ready.id
    reviewer, other, owing = [
        await as_reviewer(client, floor, member) for member in floor.reviewers
    ]
    await add_membership(db, task_id=task_id, user_id=owing.user_id, task_role="project_leader")
    await db.commit()
    for unit in units:
        await owing.owes(unit)
    return {
        "annotator": floor.annotators[0].browser,
        "reviewer": reviewer.browser,
        "other reviewer": other.browser,
        "leader": floor.ready.leader,
        "leader who owes his own": owing.browser,
        "nobody": await sign_in(client, db, "nobody@example.com"),
    }


ANSWER: Seen = {"theirs": {"data.answer.outputs.value.text"}}
"""What every reviewer has who may open a unit: the annotation."""
BOTH_SIDES: Seen = {
    "theirs": {"data.answer.value.text", "data.arbitration.items.annotator.value.text"},
    "corrected": {"data.arbitration.items.reviewer.value.text"},
    "review": {"data.arbitration.items.reviewerReason"},
}
"""What a project leader has of a unit that is open to him."""
CARD: Seen = {
    "theirs": ANSWER["theirs"] | {"data.finalCard.conflicts.item.text"},
    "corrected": {"data.finalCard.results.value.text"},
}
"""What the card of a unit settled with the reviewer's side has, without a reason."""


async def _history(floor: Floor, unit: uuid.UUID, ruler: Ruler) -> dict[str, set[str]]:
    """Return which marks each role reads in the record of a unit."""
    reader, found = HistoryReader(floor.db), {}
    accounts = {
        "annotator": await floor.user_of(floor.annotators[0].member),
        "reviewer": await floor.user_of(floor.reviewers[1]),
        "project_leader": await ruler.leader.user_id(),
    }
    for role, user in accounts.items():
        viewer = await reader.viewer(floor.ready.id, user, role)  # type: ignore[arg-type]
        assert viewer is not None
        rows = "".join(
            f"{getattr(row, 'reason', '')} {getattr(row, 'snapshot', '')}"
            for row in await reader.timeline(viewer, unit)
        )
        found[role] = {name for mark, name in MARKS.items() if mark in rows}
    await floor.db.commit()
    return found


async def test_marks_are_only_where_they_may_be(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 裁定的內容只到該到的地方: while it is open, while it waits for the pool, and
    settled; nothing of the test set is told to anybody."""
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    floor, _ = await _disputed(
        client, account_db, slots=3, reviewers=3, arbiters=0, files=[marked_file()]
    )
    waiting, settled = units = floor.slots[:2]
    ruler, everything = await _ruler(floor), list[str]()
    people = await _people(client, floor, units)

    async def seen(unit: uuid.UUID) -> dict[str, Seen]:
        return {who: await _look(each, floor, (unit,), everything) for who, each in people.items()}

    opened, records = await seen(waiting), [await _history(floor, waiting, ruler)]
    for unit, choice in ((waiting, NEITHER), (settled, "reviewer")):
        everything += [said(await _rule(ruler, unit, choice)) for _ in range(2)]
    left, final = await seen(waiting), await seen(settled)
    records += [await _history(floor, unit, ruler) for unit in (waiting, settled)]

    nothing = dict.fromkeys(("annotator", "nobody"), {})
    own = ANSWER | {
        "corrected": {"data.review.outputs.value.text"},
        "review": {"data.review.outputs.reason"},
    }
    owing = "leader who owes his own"
    others: dict[str, Seen] = {"reviewer": own, "other reviewer": ANSWER}
    assert opened == nothing | others | {"leader": BOTH_SIDES, owing: {}}
    # The reason of what is left is in the pool, which has one item, and nowhere else.
    pool: Seen = {"why": {"data.items.reason"}}
    assert left == nothing | others | {"leader": pool, owing: {}}
    cards: dict[str, Seen] = dict.fromkeys(("reviewer", "other reviewer"), CARD)
    assert final == nothing | cards | {"leader": pool, owing: {}}
    mine: set[str] = {"theirs"}
    assert [each["annotator"] for each in records] == [mine] * 3
    assert [each["reviewer"] for each in records] == [set()] * 3
    assert [each["project_leader"] for each in records] == [
        {"theirs", "corrected", "review"},
        {"theirs", "corrected", "review", "why"},
        set(),
    ]
    await _nothing_protected(floor, "".join(everything), log, caplog)


# --- 測試集 -----------------------------------------------------------------------------

CONFIG: Mapping[str, Any] = {"field_role_map": {"text": "input", "id": "evidence"}}


async def _asked(world: World, names: dict[str, str], who: str | Browser) -> dict[str, str]:
    """Return all that somebody is told by the four operations, and by every refusal."""
    asking = Asking(world, names, who, call)
    units = [unit for unit, _, _ in await units_of_run(world.db)]
    for operation in (RULINGS, POOL):
        for how in ({}, {"limit": 1, "offset": 1}, {"runType": "official_run"}, {"limit": 0}):
            await asking.ask(operation, **how)
    bodies: list[tuple[str, Any]] = []
    for unit in (*units[:7], NOBODYS_UNIT):
        for locale in LOCALES:
            read = await asking.ask(UNIT, unit=unit, locale=locale)
        data = read.json()["data"]
        items = ((data or {}).get("arbitration") or {}).get("items", ())
        body = [
            {"outputType": e["outputType"], "itemKey": e["itemKey"], "reason": ""} for e in items
        ]
        bodies.append((str(unit), body))
    for unit, items in bodies:
        for note, choice, revision in (
            ("none chosen", None, "1"),
            ("changed", "reviewer", "9"),
            ("whole", NEITHER, "1"),
            ("again", NEITHER, "1"),
            ("another", "reviewer", "1"),
        ):
            chosen = [each | {"choice": choice} for each in items] or [_ruled(choice)]
            content = arbitration_body(chosen, revision)
            await asking.ask(RULE, note=note, unit=unit, content=content)
    # What he left has got a random name by now.
    votes = await world.db.execute(select(VOTE.id, VOTE.assignment_id).order_by(VOTE.item_no))
    names.update({str(vote): f"<exception of {names[str(unit)]}>" for vote, unit in votes})
    await world.db.commit()
    await asking.ask(POOL, note="after")
    await asking.ask(RULE, unit=units[0], content=b"{")
    return asking.told


async def test_a_test_set_changes_nothing_of_what_anybody_is_told(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 哪一個角色都看不出測試集: the four operations and every refusal, in two worlds
    that differ in nothing but a test set."""
    told: list[list[dict[str, str]]] = []
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
            names = await set_up_review(world)
            await open_to_the_leader(world, 0, 6)
            # One of them is on an item he still has to annotate himself.
            mail = "leader-who-annotates@example.com"
            himself = await member_of(world.db, world.task_id, mail, "annotator")
            await add_slot_on(world.db, (await units_of_run(world.db))[0][0], himself)
            alone = await sign_in(
                world.http, world.db, "alone@example.com", Role(world.task_id, "project_leader")
            )
            # A name of his own for everybody, so that no code made from an account is told.
            await world.db.execute(update(User).values(name=User.email))
            await world.db.commit()
            people = ("reviewer", "leader who annotates", alone)
            told.append([await _asked(world, names, who) for who in people])

    plain, marked = told
    for one, other in zip(plain, marked, strict=True):
        assert one.keys() == other.keys()
        for key in one:
            assert one[key].split(",") == other[key].split(","), key
    statuses = [{text[:3] for text in seen.values()} for seen in marked]
    assert statuses[0] == {"404"}
    assert {"200", "400", "404", "409", "422"} <= statuses[2]
    everything = "".join(text for seen in marked for text in seen.values())
    for shown in ("公開的文字", "ASP-0"):
        assert shown in everything
    for hidden in ("CANARY-ANSWER", "gold", "split", "train"):
        assert hidden not in everything
