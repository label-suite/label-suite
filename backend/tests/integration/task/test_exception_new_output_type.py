"""Resolving exceptions of output types nobody has written code for (Hard Rule 5).

``made_up_marks`` and ``made_up_links`` are in no catalog of the platform; only its two data files
are served with two more entries. Each of the four ways, what an answer of his own can connect and
what leaves with an entity have to be right for them like for any other.
"""

from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.exceptions import ANN, BOB, RELATION, ROME, answered, leader_of, leave_open
from tests.support.invented_outputs import LINKS, MARKS, invented_outputs
from tests.support.review_sending import kept
from tests.support.ruling import marked_court, span
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "cannot tell"}


@pytest.fixture(autouse=True)
def _made_up(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with the two made-up output types."""
    with invented_outputs(app):
        yield


async def test_made_up_output_types_are_resolved_in_every_way(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 虛構的輸出類型不必改程式: a side of one entity, another left out, then relations of
    his own, one of which uses the entity that is gone; and in the other unit his own entities."""
    mine = [answered(MARKS, {"spans": [ANN, BOB]}), answered(LINKS, {"triples": [RELATION]})]
    where = await marked_court(client, account_db, [mine] * 2, kind="official_run")
    changed = {**answered(MARKS, {"spans": [ANN, ROME]}), "decision": "modify", "reason": "one"}
    for unit in where.floor.slots:
        await where.jia.sent(unit, {MARKS: changed, LINKS: BYPASS})
        await leave_open(where, unit, 0, 1, 2)
    leader = leader_of(where.floor)
    one, other = where.floor.slots
    of_bob, of_rome, links = await leader.ids(one)

    await leader.resolve(of_bob, "annotator")
    await leader.resolve(of_rome, "exclude")
    told = await leader.item(links)
    today = {name: value for name, value in span("today").items() if name != "label"}
    nowhere = {"triples": [RELATION | {"object": today}]}
    refused = await leader.send(links, "custom", own=nowhere)
    await leader.resolve(links, "custom", own={"triples": [RELATION]})

    assert told["connectableEntities"] == [ANN, BOB]
    body = assert_status(refused, 400, "EXCEPTION_INVALID")
    assert [(each["field"], each["code"]) for each in body["errors"]] == [
        ("customAnswer.value.triples.0", "not_connectable")
    ]
    [final] = (await kept(account_db)).finals
    assert [each["value"] for each in final.payload["outputs"]] == [
        {"spans": [ANN, BOB]},
        {"triples": [RELATION]},
    ]
    assert final.payload["excluded"] == [
        {"output_key": MARKS, "item": {"spans": [ROME]}, "only_reviewer": True}
    ]

    await leader.decide(other, 1, "custom", own={"spans": [ANN]})
    await leader.decide(other, 3, "annotator")
    card: dict[str, Any] = (await where.jia.who.unit(other))["finalCard"]
    assert [each["value"] for each in card["results"]] == [{"spans": [ANN]}, {"triples": []}]
    assert card["leftOut"] == [{"outputType": LINKS, "relation": {"triples": [RELATION]}}]
    assert card["basis"] == ["exception_annotator", "exception_custom"]
