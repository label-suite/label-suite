"""Whoever still has to annotate an item himself is refused alike everywhere (spec
review-workspace-access "自己還沒送出同一筆時什麼都不給"; design D2).

The frame, one unit and saving a draft ask the same question before any of them looks at the unit,
so what they say does not depend on it. Everything about the units carries a marker here.
"""

import io
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.models import AnnotationHistoryEvent
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.factories.datasets import source_file
from tests.support.annotation_writes import label, output
from tests.support.history import submit_slot
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import (
    DRAFT,
    FRAME,
    UNIT,
    Reviewer,
    as_reviewer,
    decision,
    draft_body,
    rename,
)
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

KINDS = ("his to review", "somebody else's", "in dispute", "finalized", "not submitted")
REASON = output("multi_label", bypassed=True, reason="CANARY-reason")


async def _floor(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Floor, Reviewer]:
    """Return one slot of each of ``KINDS``, in that order, and the reviewer."""
    file = source_file(
        [{"text": f"CANARY-question {number}"} for number in range(6)], public=["text"]
    )
    floor = await add_floor(
        client,
        db,
        reviewers=2,
        slots=len(KINDS),
        kind="dry_run",
        files=[file],
        outputs=("single_label", "multi_label"),
    )
    await rename(db, floor.annotators[0].member, "CANARY-annotator")
    jia, yi = floor.reviewers
    mine, theirs, disputed, settled, waiting = floor.slots
    for slot in (mine, theirs, disputed, settled):
        assert (await floor.write(slot, label(), REASON)).status_code == 200
    await floor.write(waiting, label(), REASON, action="draft")
    await give_unit(db, mine, jia)
    await give_unit(db, theirs, yi)
    await review_unit(db, disputed, yi)
    await review_unit(db, settled, yi, settled=True)
    return floor, await as_reviewer(client, floor, jia)


def _told(response: httpx.Response) -> tuple[str, list[tuple[str, str]]]:
    """Return everything a refusal says but which request it was and when."""
    body = assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
    text = response.text.replace(body["traceId"], "-").replace(body["timestamp"], "-")
    headers = [
        (name, value.replace(body["traceId"], "-")) for name, value in response.headers.items()
    ]
    return text, headers


async def _refusals(
    jia: Reviewer, **how: Any
) -> dict[str, list[tuple[str, list[tuple[str, str]]]]]:
    """Ask for every unit in all three ways and return what each way says of each."""
    floor, told = jia.floor, {FRAME: [], UNIT: [], DRAFT: []}  # type: ignore[var-annotated]
    writer = str(floor.annotators[0].member)
    body = draft_body([decision("multi_label", "bypass", reason="CANARY-decision")])
    for slot in floor.slots:
        address = {"datasetItemId": str(await floor.item_of(slot)), "annotatorId": writer}
        told[FRAME].append(_told(await jia.ask(FRAME, **address, **how)))
        told[UNIT].append(_told(await jia.ask(UNIT, unit=slot, **how)))
        told[DRAFT].append(_told(await jia.ask(DRAFT, unit=slot, content=body, **how)))
    return told


@pytest.mark.parametrize("own", [None, "saved"], ids=["not begun", "only a draft"])
@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_all_three_say_the_same_of_every_kind_of_unit(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
    own: str | None,
    locale: str,
) -> None:
    """Scenario: 三個操作說的都一樣."""
    floor, jia = await _floor(client, account_db)
    for slot in floor.slots:
        await jia.owes(slot, own)

    async def written() -> list[int | None]:
        await account_db.rollback()
        models = (AnnotationReviewDraft, AnnotationHistoryEvent)
        return [
            await account_db.scalar(select(func.count()).select_from(model)) for model in models
        ]

    before, log = await written(), capture_logs(app.state.settings)

    told = await _refusals(jia, locale=locale)

    texts = [text for each in told.values() for text, _ in each]
    assert len(texts) == 3 * len(KINDS)
    assert len(set(texts)) == 1
    for each in told.values():
        assert all(headers == each[0][1] for _, headers in each)
    assert "CANARY" not in repr(told)
    assert "CANARY" not in log.getvalue()
    assert await written() == before


async def test_once_he_has_submitted_everything_is_as_usual(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 送出之後照常: what he had decided is still there, and he can go on."""
    floor, jia = await _floor(client, account_db)
    mine = floor.slots[0]
    marks = [each["answerMark"] for each in (await jia.unit(mine))["answer"]["outputs"]]
    saved = await jia.save(mine, decision(mark=marks[0]), revision="none")
    revision = saved.json()["data"]["revision"]
    before = await jia.unit(mine)
    own = await jia.owes(mine)
    refused = await jia.save(mine, revision=revision)

    await submit_slot(account_db, own)

    assert_status(refused, 409, "REVIEW_OWN_ITEM_PENDING")
    assert await jia.unit(mine) == before
    assert before["draft"]["decisions"] != []
    item, writer = await floor.item_of(mine), floor.annotators[0].member
    assert (await jia.frame(item, writer))["current"]["unitId"] == str(mine)
    assert (await jia.save(mine, revision=revision)).status_code == 200
