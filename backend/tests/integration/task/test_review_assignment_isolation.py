"""What assigning the reviews may not depend on, and what an annotator may not learn from it (spec
review-assignment "分派不看答案、測試集與輸出類型", "標記員看不出有沒有人審自己的那一筆"; Hard Rules
5 and 6).
"""

import io
import re
import uuid
from collections.abc import Callable
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.factories.datasets import SourceFile, source_file
from tests.support.annotation_list import acting_path
from tests.support.annotation_workspace import FRAME, QUEUE
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.leak_calls import CALLS, operations
from tests.support.leak_scan import Scan, forbidden_statement, said, sent_statements
from tests.support.leak_scene import DOCUMENT, target_of
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import add_review_draft, give_unit
from tests.support.task_list import Role, sign_in
from tests.support.task_members import impact_path

pytestmark = pytest.mark.integration

RECORDS = 12


def _file(answer: str, tests: range) -> SourceFile:
    """Return records whose public text is always the same and whose protected half is not."""
    return source_file(
        [
            {
                "text": f"text {number}",
                "split": "test" if number in tests else "train",
                "gold": f"CANARY-{answer}-{number}",
                "note": f"CANARY-{answer}-note",
            }
            for number in range(RECORDS)
        ],
        public=["text"],
        split=["split"],
        answer=["gold"],
        other=["note"],
    )


async def _story(floor: Floor, newcomer: str) -> list[list[int | None]]:
    """Do the same with a task and return who has each unit after every step, by their place."""
    told: list[list[int | None]] = []
    slots = [*floor.prepared, *floor.slots]
    people = list(floor.reviewers)

    async def note() -> None:
        units = await floor.units()
        places = {member: place for place, member in enumerate(people)}
        told.append([None if (who := units.get(slot)) is None else places[who] for slot in slots])

    for number in range(3):
        await floor.submit(number)
        await note()
    assert (await floor.set_status(people[0], "disabled")).is_success
    await note()
    people.append(await floor.join((await add_user(floor.db, email=newcomer)).id))
    await note()
    for number in range(3, len(floor.slots)):
        await floor.submit(number)
        await note()
    return told


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_only_what_is_protected_differs_and_the_reviewers_are_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, kind: str
) -> None:
    """Scenario: 只差答案與切分的兩份資料分派相同."""
    told = []
    with sent_statements(app.state.engine.sync_engine) as sent:
        for name, tests in (("one", range(0)), ("two", range(0, RECORDS, 2))):
            floor = await add_floor(
                client,
                account_db,
                kind="dry_run" if kind == "dry_run" else "official_run",
                pending=[0, 1],
                slots=6,
                name=f"{name}-",
                files=[_file(name, tests)],
            )
            told.append(await _story(floor, f"new-{name}@example.com"))

    assert told[0] == told[1]
    assert len({who for who in told[0][-1] if who is not None}) > 1
    assert [each for each in sent if forbidden_statement(each)] == []
    own = [each for each in sent if "annotation_review_unit" in each]
    assert len(own) > 20
    for word in ("answer_payload", "config_payload", "decision_payload", "public_payload"):
        assert [each for each in own if word in each] == []


_RANDOM = re.compile(r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}")
_TIME = re.compile(r"\d{4}-\d\d-\d\dT[\d:.]+Z")


async def _annotators_view(floor: Floor) -> tuple[str, list[str]]:
    """Submit, change and read back an item; return all that was said, and as compared."""
    browser, task_id = floor.annotators[0].browser, floor.ready.id
    slot = floor.slots[0]
    told = [await floor.write(slot, label(name)) for name in ("positive", "positive", "neutral")]
    told.append(await floor.write(slot, action="draft"))
    item = (await floor.item_of(slot)).hex
    for part in (FRAME, QUEUE, f"{QUEUE}/{uuid.UUID(item)}", "annotation-items"):
        told.append(
            await browser.request(
                "GET", acting_path(task_id, "annotator", part), params={"runType": floor.kind}
            )
        )
    told.append(await browser.request("GET", f"/api/v1/tasks/{task_id}/task-member-overview"))
    everything = [said(each) for each in told]
    return "\n".join(everything), [_TIME.sub("@", _RANDOM.sub("-", each)) for each in everything]


async def test_an_annotator_cannot_tell_whether_anybody_reviews(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 有沒有審核員時送出的回應相同 (and annotation-submission "看不出有沒有審核員")."""
    views = []
    for name, reviewers in (("a", 3), ("b", 0)):
        floor = await add_floor(
            client, account_db, kind="dry_run", reviewers=reviewers, arbiters=0, name=name
        )
        text, compared = await _annotators_view(floor)
        given = await floor.given(floor.slots[0])
        assert given == ([0] if reviewers else [None])
        if reviewers:
            for member in floor.reviewers:
                assert str(member) not in text
                assert str(await floor.user_of(member)) not in text
            # The comparison is worth something: who has the unit changes nothing that is read.
            await give_unit(account_db, floor.slots[0], floor.reviewers[2])
        views.append(compared)

    assert views[0] == views[1]
    assert re.findall(r"(?<!p)review", "".join(views[0]).lower()) == []
    assert [each[:3] for each in views[0]] == ["200", "200", "200", "409", *["200"] * 4, "403"]


async def test_the_leak_scan_names_a_page_of_an_annotator_that_tells_the_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The scan of every endpoint looks for whoever has a review unit, and finds them."""
    floor = await add_floor(client, account_db, kind="dry_run")
    await floor.submit(0)
    owner = await account_db.scalar(select(User.email).where(User.id == await floor.leader_id()))
    assert owner is not None
    ready = replace(floor.ready, annotators=(floor.annotators[0].member,) * 3)
    target = await target_of(account_db, ready, "a0@example.com", owner)
    scan = Scan(floor.annotators[0].browser, account_db, app.state.engine.sync_engine)
    [page] = [each for each in operations(DOCUMENT) if each.id == "getAnnotationWorkspaceItem"]
    await scan.call(page, target, await CALLS[page.id](target))
    assert (scan.statuses, scan.leaks) == ({page.id: 200}, [])

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = str(floor.reviewers[0])

    client.event_hooks["response"].append(give_away)
    await scan.call(page, target, await CALLS[page.id](target))

    assert scan.leaks == [f"{page.id}: reviewer of {floor.slots[0]}"]


@pytest.mark.parametrize(
    "table", ["annotation_review_draft", "annotation_review_submission_revision"]
)
def test_the_leak_scan_names_a_query_for_what_a_reviewer_decided(table: str) -> None:
    assert forbidden_statement(f"SELECT {table}.id, {table}.decision_payload")
    assert not forbidden_statement(f"SELECT {table}.id, {table}.version")


MARK = "CANARY-draft"


async def _reads(floor: Floor, people: dict[str, Browser]) -> dict[str, str]:
    """Return what everybody but the draft's reviewer is told, refusals too, as compared."""
    task_id, told = floor.ready.id, {}
    for name, browser in people.items():
        role = "annotator" if name == "annotator" else "reviewer"
        paths = [
            f"/api/v1/tasks/{task_id}/{part}"
            for part in ("task-member-overview", "task-overview", "task-settings-detail")
        ]
        item = await floor.item_of(floor.slots[0])
        for part in ("annotation-items", FRAME, QUEUE, f"{QUEUE}/{item}"):
            paths.append(acting_path(task_id, role, part))
        for member in floor.reviewers:
            paths.append(impact_path(task_id, member))
        for path in paths:
            params = {"runType": floor.kind} if "acting-roles" in path else None
            answer = said(await browser.request("GET", path, params=params))
            told[f"{name} {path}"] = _TIME.sub("@", _RANDOM.sub("-", answer))
            assert MARK not in answer
    return told


async def test_nobody_else_can_tell_that_there_is_a_draft(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 有沒有草稿時別人看到的完全相同."""
    floor = await add_floor(client, account_db, kind="dry_run", reviewers=1)
    other = await sign_in(client, account_db, "r@example.com", Role(floor.ready.id, "reviewer"))
    people = {
        "leader": floor.ready.leader,
        "reviewer": other,
        "annotator": floor.annotators[0].browser,
    }
    await floor.submit(0)
    log = capture_logs(app.state.settings)
    before = await _reads(floor, people)

    await add_review_draft(account_db, floor.slots[0], floor.reviewers[0], mark=MARK)

    assert await _reads(floor, people) == before
    for name in people:
        assert any(told[:3] == "200" for asked, told in before.items() if asked.startswith(name))
    assert MARK not in log.getvalue()
