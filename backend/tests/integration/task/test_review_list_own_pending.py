"""What a reviewer's list says of an item he still has to annotate himself (spec 04-01 第 89–91 條).

Covers "自己還沒送出標記的那幾筆不提供答案" of the spec review-unit-list, the platform's half.
What the others answered may not change a single character of a response, nor leave the database
(Hard Rule 6). Nothing here is sorted before it is compared.
"""

import re
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationRecord
from tests.support.history import submit_slot
from tests.support.review_list import ITEM, another, ask, listed, own_floor, stored, units_of
from tests.support.review_sending import really_review
from tests.support.review_workspace import Reviewer
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

LABEL, SCORE, TEXT = "single_label", "single_dimension", "free_text"


def _answer(label: str, score: float, text: str = "CANARY-TEXT") -> list[dict[str, Any]]:
    return [
        stored(LABEL, {"paths": [[label]]}),
        stored(SCORE, {"scores": [{"dimension": "score", "value": score}]}),
        stored(TEXT, {"text": text}),
    ]


async def _scene(
    client: httpx.AsyncClient, db: AsyncSession, *, reviewed: bool = False
) -> tuple[Reviewer, list[uuid.UUID], uuid.UUID, uuid.UUID]:
    """Return a reviewer who owes the first of two items, its two units, and that of the other.

    With ``reviewed`` he sent a review of the second unit before he was given the item himself.
    """
    jia = await own_floor(client, db, LABEL, SCORE, TEXT, slots=2)
    floor, (owed, free) = jia.floor, jia.floor.slots
    units = [
        (await another(floor, owed, name, jia.member, outputs=_answer("positive", 1)))[0]
        for name in ("王小明", "李雅婷")
    ]
    other, _ = await another(floor, free, "陳怡", jia.member, outputs=_answer("negative", 5))
    if reviewed:
        await really_review(floor, units[1], jia.member)
    own = await jia.owes(owed, "saved")
    return jia, units, other, own


async def test_the_rows_stay_without_anything_of_the_answers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S217] 自己沒送出就先不能審那一筆: he only saved a draft."""
    jia, units, other, _ = await _scene(client, account_db, reviewed=True)

    response = await ask(jia.browser, jia.floor.ready.id)

    page = response.json()["data"]
    assert units_of(page["items"]) == [*units, other]
    assert (page["total"], page["unitCount"]) == (3, 3)
    assert [row["review"] is None for row in page["items"]] == [True, True, False]
    first = page["items"][0]
    assert (first["annotator"]["name"], first["action"]) == ("王小明", "edit")
    assert first["submittedAt"] is not None
    assert "positive" not in response.text
    # What is not his own business is on the row he may see.
    assert response.text.count("CANARY") == 1


def _said(response: httpx.Response) -> str:
    """Return all a response says but which request it was and when."""
    assert response.status_code == 200, response.text
    body = response.json()
    text = f"{sorted(response.headers.items())}{response.text}"
    return text.replace(body["traceId"], "-").replace(body["timestamp"], "-")


@contextmanager
def _sent(engine: Engine) -> Iterator[list[str]]:
    """Collect every statement with its values, the ids in one spelling."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        seen.append(re.sub(r"\s+", " ", f"{statement} {values}").replace("-", ""))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


ASKED: tuple[dict[str, Any], ...] = (
    {},
    {"locale": "zh-TW"},
    {"state": "pending"},
    {"state": "disputed"},
    {"state": "finalized"},
    {"limit": 1},
    {"limit": 2, "offset": 1},
    {"offset": 3},
    *(
        {"search": typed, "timeZone": "Asia/Taipei", "locale": locale, **more}
        for typed in ("positive", "negative", "5", "CANARY", "bypass", "王小明", "待審", "text")
        for locale in ("zh-TW", "en")
        for more in ({}, {"state": "pending", "limit": 1})
    ),
)
"""What he asks for while the others' answers change."""


async def test_other_answers_change_not_one_character(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """換掉別人的答案，回應逐字相同, and no statement asks for one."""
    db = account_db
    jia, units, other, own = await _scene(client, db)

    async def told() -> tuple[list[str], list[list[str]]]:
        said, statements = [], []
        for how in ASKED:
            with _sent(app.state.engine.sync_engine) as sent:
                said.append(_said(await ask(jia.browser, jia.floor.ready.id, **how)))
            statements.append([each for each in sent if "answer_payload" in each])
        return said, statements

    before, asked = await told()
    for outputs in (
        _answer("negative", 1),
        _answer("positive", 5),
        [stored(LABEL, bypassed=True, reason="CANARY"), *_answer("positive", 1)[1:]],
        _answer("positive", 1, "CANARY " * 200_000),
        [stored("CANARY", "broken")],
    ):
        await db.execute(
            update(AnnotationRecord)
            .where(AnnotationRecord.assignment_id.in_(units))
            .values(answer_payload={"outputs": outputs})
        )
        await db.commit()
        now, asked_now = await told()
        assert now == before
        assert [len(each) for each in asked_now] == [len(each) for each in asked]

    everything = [each for some in asked for each in some]
    assert any(other.hex in each for each in everything)
    assert not [each for each in everything for slot in (*units, own) if slot.hex in each]
    # A page with nothing but such rows asks for no answer at all.
    assert asked[ASKED.index({"limit": 1})] == []


async def test_once_he_submitted_everything_is_there(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """送出之後照常: his own answer counts too, and the row of it is there when it is his."""
    db = account_db
    jia = await own_floor(client, db, LABEL)
    [slot] = jia.floor.slots
    positive = [stored(LABEL, {"paths": [["positive"]]})]
    await another(jia.floor, slot, "王小明", jia.member, outputs=positive)
    own = await jia.owes(slot)
    before = await listed(jia)

    await submit_slot(db, own, outputs=[stored(LABEL, {"paths": [["neutral"]]})])
    [row] = (await listed(jia))["items"]

    assert [each["review"] for each in before["items"]] == [None]
    assert row["review"]["results"][0]["lines"] == [["positive"]]
    assert row["review"]["statistics"][0]["counts"] == [
        {"name": "positive", "count": 1},
        {"name": "neutral", "count": 1},
    ]


async def test_the_item_on_its_own_is_refused_whether_he_has_a_unit_of_it_or_not(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """那一筆的補讀一樣被擋: word for word, and no answer is read for it."""
    jia = await own_floor(client, account_db, LABEL, SCORE, TEXT, slots=3)
    floor, (mine, theirs, untouched) = jia.floor, jia.floor.slots
    await another(floor, mine, "王小明", jia.member, outputs=_answer("positive", 1))
    await another(floor, theirs, "李雅婷", floor.reviewers[1], outputs=_answer("negative", 5))
    for slot, status in ((mine, "saved"), (theirs, None), (untouched, None)):
        await jia.owes(slot, status)

    told = []
    with _sent(app.state.engine.sync_engine) as sent:
        for slot in floor.slots:
            item = await floor.item_of(slot)
            response = await ask(jia.browser, floor.ready.id, ITEM, item=item)
            body = assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
            text = f"{sorted(response.headers.items())}{response.text}"
            told.append(text.replace(body["traceId"], "-").replace(body["timestamp"], "-"))

    assert told[0] == told[1] == told[2]
    assert not [word for word in ("CANARY", "王小明", "positive") if word in told[0]]
    assert not [each for each in sent if "answer_payload" in each]
