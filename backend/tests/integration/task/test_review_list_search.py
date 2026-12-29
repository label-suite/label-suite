"""Searching a reviewer's list (spec 04-01 §篩選與搜尋; reviewer-list-rows D8).

Covers "搜尋比對看得到的字，不比對答案" of the spec review-unit-list. Every expected result is
written down, and both databases have to give it.
"""

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationRecord, TaskItemSearchText
from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.history import add_person, add_slot_on, membership_status, submit_slot
from tests.support.leak_scan import sent_statements
from tests.support.publications import close_account
from tests.support.review_list import (
    ZONE,
    another,
    ask,
    listed,
    own_floor,
    stored,
    units_of,
    whole_list,
)
from tests.support.review_sending import really_review
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer, as_reviewer, rename
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

LABEL, SCORE = "single_label", "single_dimension"
WANG = "王小明"
TALK = [{"said": "你好", "who": WANG}, {"said": "再見", "who": "乙"}]
THREAD = {"column": "text", "text": "said", "speaker": "who", "turn_id": None, "reply_to": None}


async def _found(who: Reviewer, typed: str, **how: Any) -> list[uuid.UUID]:
    """Return the units a search finds, and hold its total against the number of rows."""
    how = {"timeZone": ZONE, "locale": "zh-TW"} | how
    page = await listed(who, search=typed, **how)
    assert page["total"] == len(page["items"])
    return units_of(page["items"])


async def _one_each(who: Reviewer, *names: str, **answer: Any) -> list[uuid.UUID]:
    """Let one more person of each name submit the next item; return the units."""
    slots = who.floor.slots
    return [
        (await another(who.floor, slot, name, who.member, **answer))[0]
        for slot, name in zip(slots, names, strict=False)
    ]


async def test_names_and_the_notes_of_a_state_are_found_and_answers_are_not(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S226] 審核員搜得到姓名與狀態的註記."""
    db, settings = account_db, {LABEL: {"label_options": [{"name": "正面", "color": "#10B981"}]}}
    jia = await own_floor(client, db, LABEL, SCORE, slots=3, settings=settings)
    answers = [
        stored(LABEL, {"paths": [["正面"]]}),
        stored(SCORE, {"scores": [{"dimension": "score", "value": 4.75}]}),
    ]
    wang, li, chen = await _one_each(jia, WANG, "李雅婷", "陳怡", outputs=answers)
    await really_review(jia.floor, li, jia.member, settled=True)
    await really_review(jia.floor, chen, jia.member)

    assert await _found(jia, WANG) == await _found(jia, "小明", locale="en") == [wang]
    assert await _found(jia, "已鎖定") == await _found(jia, "locked", locale="en") == [li]
    assert await _found(jia, "未定稿") == [chen]
    assert await _found(jia, "not finalized", locale="en") == [chen]
    assert await _found(jia, "爭議中 · 未定稿") == [chen]
    assert await _found(jia, "FINALIZED", locale="en") == [li, chen]
    # No answer, no number of the statistics and no word of the other language.
    for typed in ("正面", "4.75", "×", "locked", "已送出", "仲裁"):
        assert await _found(jia, typed) == [], typed
    page = await listed(jia, search="正面", timeZone=ZONE)
    assert (page["items"], page["total"], page["unitCount"]) == ([], 0, 3)


async def test_a_speaker_is_found_without_the_colon_of_the_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S196][04-01-S206] 連著冒號搜發言者搜不到; 發言者接著文字搜得到."""
    records = [{"id": f"t-{number}", "text": TALK} for number in range(2)]
    file = source_file(records, public=["id", "text"])
    jia = await own_floor(client, account_db, LABEL, files=[file])
    await set_config(account_db, jia.floor.ready.id, thread_field_map=THREAD)
    [unit] = await _one_each(jia, "李雅婷")

    [row] = (await listed(jia, search="王小明你好", timeZone=ZONE, locale="zh-TW"))["items"]

    assert (row["unitId"], row["summary"]) == (str(unit), "王小明：你好")
    assert await _found(jia, "王小明：") == []


async def _codes(who: Reviewer) -> dict[str, str | None]:
    return {row["unitId"]: row["annotator"]["code"] for row in await whole_list(who)}


@pytest.mark.parametrize(("locale", "deleted"), [("zh-TW", "已刪除的使用者"), ("en", "deleted")])
async def test_a_code_is_found_where_it_is_shown(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str, deleted: str
) -> None:
    """[04-01-S236] 看得到的短碼才搜得到."""
    db = account_db
    jia = await own_floor(client, db, LABEL, slots=3)
    floor, (first, second, third) = jia.floor, jia.floor.slots
    one, person = await another(floor, first, WANG, jia.member)
    two, _ = await another(floor, first, WANG, jia.member)
    alone = await add_slot_on(db, second, person)
    await submit_slot(db, alone)
    await give_unit(db, alone, jia.member)
    gone, left = await another(floor, third, "someone", jia.member)
    await close_account(db, left, deleted=True)
    codes = await _codes(jia)

    assert codes[str(alone)] is None
    assert codes[str(gone)] == "ABC234"
    code, other = codes[str(one)], codes[str(two)]
    assert code and other and code != other
    assert await _found(jia, f"#{code}", locale=locale) == [one]
    assert await _found(jia, f"{WANG} #{code}".lower(), locale=locale) == [one]
    assert await _found(jia, other, locale=locale) == [two]
    assert await _found(jia, "#ABC234", locale=locale) == [gone]
    assert await _found(jia, deleted, locale=locale) == [gone]
    assert await _found(jia, "#", locale=locale) == [one, two, gone]
    assert await _found(jia, WANG, locale=locale) == [one, two, alone]
    # What somebody was called before the account was deleted is nowhere on the page.
    assert await _found(jia, "someone", locale=locale) == []


async def test_somebody_of_the_same_name_counts_who_is_not_on_his_list(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """同名的人不在我的清單上也算; one who only saved a draft does not."""
    db = account_db
    jia = await own_floor(client, db, LABEL, slots=2)
    floor, (first, second) = jia.floor, jia.floor.slots
    mine, person = await another(floor, first, WANG, jia.member)
    await another(floor, first, WANG, floor.reviewers[1])
    here = await add_slot_on(db, second, person)
    await submit_slot(db, here)
    await give_unit(db, here, jia.member)
    await another(floor, second, WANG, None, status="saved")

    code = (await _codes(jia))[str(mine)]

    assert code is not None
    assert await _found(jia, code) == [mine]


async def test_whoever_left_makes_no_search_longer(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """離開的成員不讓搜尋變慢: the same statements, and none of their accounts is asked for."""
    db = account_db
    jia = await own_floor(client, db, LABEL)
    slot, floor = jia.floor.slots[0], jia.floor
    mine, _ = await another(floor, slot, WANG, jia.member)
    await another(floor, slot, WANG, jia.member)
    code = (await _codes(jia))[str(mine)]

    async def told() -> tuple[list[uuid.UUID], list[str]]:
        with sent_statements(app.state.engine.sync_engine) as sent:
            found = await _found(jia, f"#{code}")
        return found, sent

    before = await told()
    for _ in range(5):
        person = await add_person(db, floor.ready.id, "annotator", WANG)
        await membership_status(db, person, "removed")
    after = await told()

    assert before[0] == [mine]
    # The statements are the same to the letter, with as many accounts in them.
    assert after == before


@pytest.mark.parametrize("arbiters", [0, 1])
async def test_a_search_and_a_state_hold_together_on_every_page(
    client: httpx.AsyncClient, account_db: AsyncSession, arbiters: int
) -> None:
    """審核員清單的搜尋加篩選翻完每一頁: 45 units match and 23 of them are pending."""
    db = account_db
    jia = await own_floor(client, db, LABEL, slots=1, reviewers=2, arbiters=arbiters)
    floor, who = jia.floor, jia
    if arbiters:
        who = await as_reviewer(client, floor, floor.reviewers[-1])
    people = [await add_person(db, floor.ready.id, "annotator", f"李 {n}") for n in range(48)]
    units = []
    for number, person in enumerate(people):
        unit = await add_slot_on(db, floor.slots[0], person.membership_id)
        await submit_slot(db, unit, outputs=[stored(LABEL, {"paths": [["positive"]]})])
        await give_unit(db, unit, who.member)
        if number % 2:
            # An arbiter also has the disputes of the others, which are put among his own.
            await really_review(jia.floor, unit, floor.reviewers[0] if arbiters else who.member)
        units.append(unit)
    for number in (5, 6, 7):
        await rename(db, people[number].membership_id, "陳怡")
    expected = [unit for number, unit in enumerate(units) if number not in (5, 6, 7)]
    pending = [unit for number, unit in enumerate(units) if number not in (5, 6, 7, 47)]
    pending = [unit for unit in pending if units.index(unit) % 2 == 0]
    params = {"search": "李", "timeZone": ZONE}

    every = await whole_list(who, **params)
    some = await whole_list(who, state="pending", **params)
    pages = [
        await listed(who, state="pending", limit=20, offset=offset, **params)
        for offset in (0, 20, 40)
    ]

    assert units_of(every) == expected
    assert units_of(some) == pending
    assert [len(page["items"]) for page in pages] == [20, 3, 0]
    assert [page["total"] for page in pages] == [23] * 3
    assert {page["unitCount"] for page in pages} == {48}


async def test_the_time_is_compared_on_the_clock_of_the_device(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    jia = await own_floor(client, db, LABEL, slots=2)
    early, late = await _one_each(jia, "甲", "乙")
    for unit, hour in ((early, 3), (late, 23)):
        await db.execute(
            update(AnnotationRecord)
            .where(AnnotationRecord.assignment_id == unit)
            .values(submitted_at=datetime(2026, 12, 22, hour, 30, tzinfo=UTC))
        )
    await db.commit()

    assert await _found(jia, "2026-12-22 11:30") == [early]
    assert await _found(jia, "2026-12-23") == [late]
    assert await _found(jia, "2026-12-21", timeZone="America/New_York") == [early]
    assert await _found(jia, ":30", timeZone="UTC") == [early, late]
    assert await _found(jia, "2026-12-23", timeZone="UTC") == []


async def test_inputs_and_places_are_found_as_an_annotator_finds_them(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The prepared texts are the same ones; a list without ids is searched by place."""
    file = source_file([{"text": f"text {letter}"} for letter in "ABCDE"], public=["text"])
    jia = await own_floor(client, account_db, LABEL, slots=5, files=[file])
    units = await _one_each(jia, *"甲乙丙丁戊")
    rows = await whole_list(jia)

    assert [row["sampleId"] for row in rows] == ["1", "2", "3", "4", "5"]
    # The other digits are in the time as well.
    for unit, row in list(zip(units, rows, strict=True))[3:]:
        assert await _found(jia, row["summary"].upper()) == [unit]
        assert await _found(jia, row["sampleId"]) == [unit]
    assert await _found(jia, "%") == await _found(jia, "_") == []


async def test_an_item_he_owes_is_found_all_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Whatever is compared is on the row also while the answers are not."""
    jia = await own_floor(client, account_db, LABEL)
    [unit] = await _one_each(jia, WANG)
    await jia.owes(jia.floor.slots[0], "saved")

    [row] = (await listed(jia, search=WANG, timeZone=ZONE))["items"]

    assert (row["unitId"], row["review"]) == (str(unit), None)
    assert await _found(jia, "待審") == [unit]


async def test_a_text_that_is_not_there_is_a_fault_and_not_a_shorter_list(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    jia = await own_floor(client, account_db, LABEL, slots=2)
    await _one_each(jia, WANG, "乙")
    item = await jia.floor.item_of(jia.floor.slots[1])
    await account_db.execute(
        delete(TaskItemSearchText).where(TaskItemSearchText.dataset_item_id == item)
    )
    await account_db.commit()

    with caplog.at_level(logging.INFO):
        for how in ({}, {"state": "pending"}):
            response = await ask(jia.browser, jia.floor.ready.id, search=WANG, timeZone=ZONE, **how)
            assert_status(response, 500, "INTERNAL_ERROR")

    assert "searchTexts=missing" in caplog.text
    assert "items=1" in caplog.text
    assert "python -m app.scripts.fill_search_texts" in caplog.text
    assert WANG not in caplog.text
