"""What nobody can learn as a reviewer: the test set, an answer, or that there is one (Hard Rule 6).

Covers "看不出標準答案與測試集" of the spec review-workspace-access. Two worlds of
``tests/support/annotation_world.py`` differ in nothing but a test set. A reviewer does the same in
both, with every unit and every refusal in both languages, and everything he is told has to be the
same text in the order it came: nothing here sorts before it compares.
"""

import re
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRunItem,
)
from tests.factories.tasks import add_membership
from tests.support.annotation_list import member_of, ok_data
from tests.support.annotation_world import World, annotation_world, by_split, world_records
from tests.support.history import add_slot_on
from tests.support.leak_scan import said
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import (
    DRAFT,
    FILE,
    FRAME,
    NOBODYS_UNIT,
    UNIT,
    UNITS,
    call,
    decision,
    draft_body,
)
from tests.support.task_list import user_id_of

pytestmark = pytest.mark.integration

CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
LOCALES = ("zh-TW", "en")
WHO = "reviewer"
MAIL = "reviewer@example.com"
_REVISION = re.compile(r'"revision":"(?:[0-9a-f]{64}|[0-9a-f]{32}:\d+)"')

type Told = dict[str, str]
"""Everything somebody was told, by what was asked."""


async def _units(db: AsyncSession) -> list[tuple[uuid.UUID, uuid.UUID, int]]:
    """Return every unit with its item and the item's place, in list order."""
    slot, listed, unit = TaskAnnotationAssignment, TaskRunItem, AnnotationReviewUnit
    rows = await db.execute(
        select(slot.id, slot.dataset_item_id, listed.list_position)
        .join(unit, unit.assignment_id == slot.id)
        .join(
            listed,
            (listed.task_run_id == slot.task_run_id)
            & (listed.dataset_item_id == slot.dataset_item_id),
        )
        .order_by(listed.list_position, slot.slot_no)
    )
    found = [(row[0], row[1], row[2]) for row in rows]
    await db.commit()
    return found


async def _set_up(world: World) -> dict[str, str]:
    """Give the reviewer units of every kind, by their place, and return what is random by name.

    Every annotator gets a name of his own, so that no code made from an account is told.
    """
    db, task_id = world.db, world.task_id
    member = await member_of(db, task_id, MAIL, "reviewer")
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=member, can_arbitrate=False, sort_order=9
        )
    )
    others = (
        await db.scalars(
            select(TaskMembership.id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == "reviewer",
                TaskMembership.id != member,
            )
        )
    ).all()
    await db.commit()
    names = {}
    annotators = await db.execute(
        select(TaskMembership.id, User.id, User.email)
        .join(User, User.id == TaskMembership.user_id)
        .where(TaskMembership.task_id == task_id, TaskMembership.task_role == "annotator")
    )
    for membership_id, user_id, email in annotators.all():
        names[str(membership_id)] = f"<{email}>"
        await db.execute(update(User).where(User.id == user_id).values(name=f"人 {email}"))
    await db.commit()
    units = await _units(db)
    assert len(units) >= 6
    for number, (slot, _, position) in enumerate(units):
        names[str(slot)] = f"<unit {number} at {position}>"
        await give_unit(db, slot, others[0] if number == 1 else member)
        if number in (2, 3):
            await review_unit(db, slot, member, settled=number == 3)
    # One item he still has to annotate himself.
    own = await add_membership(
        db, task_id=task_id, user_id=await user_id_of(db, MAIL), task_role="annotator"
    )
    await add_slot_on(db, units[4][0], own.id)
    await db.commit()
    return names


class _Asking:
    """Asks as the reviewer and keeps what he is told, without what is random."""

    def __init__(self, world: World, names: Mapping[str, str]) -> None:
        self._world, self._names = world, names
        self.told: Told = {}

    def _plain(self, response: httpx.Response) -> str:
        body = response.json()
        text = said(response)
        for value in (str(self._world.task_id), body["timestamp"], body["traceId"]):
            text = text.replace(value, "-")
        for value, name in self._names.items():
            text = text.replace(value, name)
        text = re.sub(r'"guidelineId":"[0-9a-f-]{36}"', '"guidelineId":"-"', text)
        return _REVISION.sub('"revision":"-"', text)

    async def ask(self, operation: str, **how: Any) -> httpx.Response:
        response = await call(self._world.people[WHO], self._world.task_id, operation, **how)
        named = {
            name: self._names.get(str(value), value)
            for name, value in how.items()
            if name != "content"
        }
        body = how.get("content")
        if isinstance(body, dict):  # Its revision is random.
            named["decisions"] = body["decisions"]
        elif body is not None:
            named["size"] = len(body)
        key = f"{operation} {named}"
        assert key not in self.told
        self.told[key] = self._plain(response)
        return response


async def _everything(world: World, names: Mapping[str, str]) -> Told:
    """Do everything a reviewer can in both languages, and everything that is refused."""
    asking = _Asking(world, names)
    ask, units = asking.ask, await _units(world.db)
    assert WHO in world.people
    for locale in LOCALES:
        for stage in ("dry_run", "official_run"):
            await ask(FRAME, runType=stage, locale=locale)
            for offset in range(0, len(units) + 2, 2):
                await ask(UNITS, runType=stage, limit=2, offset=offset, locale=locale)
        for item in await world.drawn():
            await ask(FRAME, datasetItemId=item, locale=locale)
        for slot, _, _ in units:
            read = await ask(UNIT, unit=slot, locale=locale)
            draft = read.json()["data"]["draft"] if read.status_code == 200 else None
            revision = draft["revision"] if draft else "none"
            body = draft_body([decision(chosen="bypass", reason=locale)], revision)
            await ask(DRAFT, unit=slot, content=body, locale=locale)
        await _refused(ask, units[0][0], locale)
    return asking.told


async def _refused(ask: Any, mine: uuid.UUID, locale: str) -> None:
    """Send what is refused whatever the dataset is."""
    wrong = draft_body([decision("free_text")])
    await ask(UNIT, unit=NOBODYS_UNIT, locale=locale)
    await ask(UNIT, unit="CANARY-ANSWER", locale=locale)
    await ask(UNIT, unit=mine, runType="gold", locale=locale)
    await ask(UNITS, limit=0, locale=locale)
    await ask(DRAFT, unit=NOBODYS_UNIT, locale=locale)
    await ask(DRAFT, unit=mine, content=wrong, locale=locale)
    await ask(DRAFT, unit=mine, content=draft_body(), locale=locale)
    await ask(DRAFT, unit=mine, content=b" " * (256 * 1024 + 1), locale=f"{locale};q=1")
    await ask(FILE, group="reviewer", locale=locale)
    await ask(FILE, group="owner", locale=locale)


async def _column(world: World) -> list[dict[str, Any]]:
    """Return the left column as it came."""
    data = ok_data(await call(world.people[WHO], world.task_id, UNITS, limit=100))
    rows: list[dict[str, Any]] = data["items"]
    return rows


async def _lead_too(world: World) -> None:
    """Make the reviewer a project leader of the task as well."""
    user = await user_id_of(world.db, MAIL)
    await add_membership(world.db, task_id=world.task_id, user_id=user, task_role="project_leader")


def _is_left_alone(told: Told) -> Told:
    """Return what does not depend on what was saved before."""
    return {asked: text for asked, text in told.items() if not asked.startswith((DRAFT, UNIT))}


async def test_a_reviewer_cannot_tell_whether_there_is_a_test_set(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """[04-02-S313][03-02-S254] Scenarios: 哪一個角色都看不出測試集;
    標記員與審核員拿不到受保護的資料; 兼任的人看到的相同; 比對真的抓得到差異."""
    told: list[tuple[Told, Told]] = []
    columns: list[list[dict[str, Any]]] = []
    tests: set[str] = set()
    items: Sequence[str] = ()
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
            names = await _set_up(world)
            alone = await _everything(world, names)
            columns.append(await _column(world))
            await _lead_too(world)
            told.append((alone, await _everything(world, names)))
            tests, items = await world.test_items(), await world.drawn()

    plain, marked = told
    assert marked == plain
    # Leading the task as well gives him nothing more.
    assert _is_left_alone(marked[1]) == _is_left_alone(marked[0])
    everything = "".join(marked[0].values())
    assert {each[:3] for each in marked[0].values()} == {"200", "404", "409", "413", "422"}
    for shown in ("公開的文字", "ASP-001", "REVIEW_OWN_ITEM_PENDING", "REVIEW_UNIT_NOT_REVIEWABLE"):
        assert shown in everything
    for hidden in ("CANARY", "gold", "split", "train"):
        assert hidden not in everything.replace("CANARY-ANSWER' ", "")
    in_run = [str(row["sample"]["datasetItemId"]) for row in columns[1]]
    assert 0 < len(tests & set(in_run)) < len(set(in_run))
    assert [item for item in items if item in in_run] == list(dict.fromkeys(in_run))
    # The comparison is worth something: an order by the split and one more key both fail it. By
    # chance one of the two orders may be the one there is, but never both.
    flat = [{**row, "datasetItemId": row["sample"]["datasetItemId"]} for row in columns[1]]
    by_the_split = [by_split(flat, tests, first=first) for first in (True, False)]
    assert any([row["datasetItemId"] for row in rows] != in_run for rows in by_the_split)
    assert _with_one_more_key(marked[0], tests) != plain[0]


def _with_one_more_key(told: Told, tests: set[str]) -> Told:
    """Return the answers as they would be if only the unit of a test item had another key."""
    return {
        asked: text.replace('"fields":', '"note":null,"fields":')
        if any(f'"datasetItemId":"{item}"' in text for item in tests)
        else text
        for asked, text in told.items()
    }


async def test_the_same_person_sees_the_same_when_he_leads_as_well(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 兼任的人看到的相同, one unit and its draft before and after."""
    file = world_records(with_test_set=True)
    async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
        names = await _set_up(world)
        [(mine, *_), *_rest] = await _units(world.db)
        body = draft_body([decision()])
        saved = await call(world.people[WHO], world.task_id, DRAFT, unit=mine, content=body)
        assert saved.status_code == 200

        async def seen() -> Told:
            asking = _Asking(world, names)
            for operation in (FRAME, UNITS, UNIT):
                await asking.ask(operation, unit=mine)
            again = draft_body([decision()], saved.json()["data"]["revision"])
            await asking.ask(DRAFT, unit=mine, content=again)
            return asking.told

        before = await seen()
        await _lead_too(world)

        assert await seen() == before
        assert all(each[:3] == "200" for each in before.values())
