"""Ruling on output types nobody has written code for (spec review-arbitration; Hard Rule 5).

``made_up_marks`` and ``made_up_links`` are in no catalog of the platform; only its two data files
are served with two more entries. What is in dispute, whether the choices fit together, the final
answer and the card have to be right for them like for any other.
"""

from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_writes import output
from tests.support.arbitration import ruled
from tests.support.invented_outputs import LINKS, MARKS, invented_outputs
from tests.support.review_sending import kept
from tests.support.ruling import marked_court, span, span_key
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

ANN, BOB, ROME, WIDER = span("Ann"), span("Bob"), span("Rome"), span("in Rome")


@pytest.fixture(autouse=True)
def _made_up(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with the two made-up output types."""
    with invented_outputs(app):
        yield


def _link(other: dict[str, Any]) -> dict[str, Any]:
    ends = [{key: each[key] for key in ("text", "start", "end")} for each in (ANN, other)]
    relation = {"text": "met", "start": 4, "end": 7}
    return {"subject": ends[0], "relation": relation, "object": ends[1]}


async def test_made_up_output_types_are_ruled_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 虛構的輸出類型不必改程式."""
    mine = [
        output(MARKS, {"spans": [ANN, BOB, ROME]}),
        output(LINKS, {"triples": [_link(BOB), _link(ROME)]}),
    ]
    where = await marked_court(
        client, account_db, [mine], settings={MARKS: {"allow_overlapping": False}}
    )
    [unit] = where.floor.slots
    changed = {**output(MARKS, {"spans": [ANN, WIDER]}), "decision": "modify", "reason": "one"}
    await where.jia.sent(unit, {MARKS: changed})

    def ruling(bob: str, rome: str, wider: str) -> list[dict[str, Any]]:
        pairs = ((BOB, bob), (ROME, rome), (WIDER, wider))
        return [ruled(MARKS, span_key(each), choice) for each, choice in pairs]

    items = (await where.arbiter.unit(unit))["arbitration"]["items"]
    both = await where.rule(unit, *ruling("annotator", "annotator", "reviewer"))
    settled = await where.settle(unit, *ruling("annotator", "reviewer", "reviewer"))

    assert [(each["outputType"], each["itemKey"], each["isWhole"]) for each in items] == [
        (MARKS, span_key(each), False) for each in (BOB, ROME, WIDER)
    ]
    body = assert_status(both, 400, "ARBITRATION_INVALID")
    assert [(each["field"], each["code"]) for each in body["errors"]] == [
        ("items.1", "overlap"),
        ("items.2", "overlap"),
    ]
    assert settled["state"] == "finalized"
    answers = [(MARKS, {"spans": [ANN, BOB, WIDER]}), (LINKS, {"triples": [_link(BOB)]})]
    [final] = (await kept(account_db)).finals
    assert [(each["kind"], each["value"]) for each in final.payload["outputs"]] == answers
    card = (await where.jia.who.unit(unit))["finalCard"]
    assert [(each["outputType"], each["value"]) for each in card["results"]] == answers
    assert card["leftOut"] == [{"outputType": LINKS, "relation": {"triples": [_link(ROME)]}}]
    assert [each["steps"][-1]["decision"] for each in card["conflicts"]] == [
        *("annotator", "reviewer", "reviewer")
    ]
