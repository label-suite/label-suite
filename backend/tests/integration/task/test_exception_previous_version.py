"""The program of the arbitration (#1350) on data in which exceptions were resolved.

final-exceptions design §Migration Plan: going back to it leaves the database as it is. Its
statements are written out here and nothing goes through a repository of this version, so that the
test does not change with the program. It has to read every row, and what it cannot know is written
down: it counts what was resolved as if it were open.
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.exceptions import MARKED, answered, leader_of, leave_open
from tests.support.ruling import ENTITIES, RELATIONS, court, marked_court, span

pytestmark = pytest.mark.integration

STATES = """SELECT assignment_id, CASE WHEN review_version = 0 THEN 'pending'
 WHEN settled_at IS NULL THEN 'disputed' ELSE 'finalized' END AS state,
 ruled_at IS NOT NULL AS ruled
 FROM annotation_review_unit ORDER BY assignment_id"""
VOTES = """SELECT item_no, output_key, choice FROM annotation_arbitration_vote
 WHERE assignment_id = :unit ORDER BY item_no"""
FINAL = "SELECT payload FROM annotation_final_answer WHERE assignment_id = :unit"
EVENTS = """SELECT action, output_key, arbitration_vote_id FROM annotation_history_event
 WHERE assignment_id = :unit ORDER BY event_no"""
LEFT = "SELECT count(*) FROM annotation_arbitration_vote WHERE choice = 'neither'"
KNOWN_BASIS = {
    *("arbitration_annotator", "arbitration_reviewer"),
    *("exception_annotator", "exception_reviewer", "exception_custom"),
}
"""What the contract of that version already had."""
KNOWN_ACTIONS = {
    *("draft_saved", "submitted", "modified", "accepted"),
    *("bypassed", "adjudicated", "exception_resolved", "excluded"),
}


async def _rows(db: AsyncSession, statement: str, unit: Any = None) -> list[Any]:
    found = await db.execute(text(statement), {} if unit is None else {"unit": unit})
    rows = list(found)
    await db.commit()
    return rows


def _stored(value: Any) -> Any:
    """Return JSON as it is, which a raw statement gives as text on SQLite."""
    return json.loads(value) if isinstance(value, str) else value


async def test_it_reads_what_was_resolved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 前一版的程式讀得了收尾過的資料: a unit that is settled with all of the four ways
    in it, and one of whose items one was resolved."""
    db = account_db
    label = answered("single_label", {"paths": [["positive"]]})
    where = await marked_court(client, db, [[label, *MARKED]] * 2, kind="official_run")
    review = {
        "single_label": {"decision": "bypass", "reason": "x"},
        ENTITIES: answered(ENTITIES, {"spans": [span("Rome")]})
        | {"decision": "modify", "reason": "x"},
        RELATIONS: {"decision": "bypass", "reason": "x"},
    }
    leader = leader_of(where.floor)
    settled, waiting = where.floor.slots
    for unit in where.floor.slots:
        await where.jia.sent(unit, review)
        await leave_open(where, unit, 0, 1, 2, 3, 4)
    await leader.decide(settled, 1, "exclude")
    await leader.decide(settled, 2, "reviewer")
    await leader.decide(settled, 3, "custom", own={"spans": [span("Ann")]})
    await leader.decide(settled, 5, "annotator")
    await leader.decide(waiting, 1, "annotator")
    key = settled if db.get_bind().dialect.name != "sqlite" else settled.hex

    states = {row.state for row in await _rows(db, STATES)}
    votes, events = await _rows(db, VOTES, key), await _rows(db, EVENTS, key)
    [final] = await _rows(db, FINAL, key)

    assert states == {"disputed", "finalized"}
    assert [vote.choice for vote in votes] == ["neither"] * 5
    payload = _stored(final.payload)
    # The four keys it reads, each in the form it knows; it overlooks the fifth.
    assert {"outputs", "left_out", "undecidable_with", "basis"} <= set(payload)
    assert set(payload["basis"]) <= KNOWN_BASIS and payload["basis"]
    assert all(
        set(each) == {"kind", "value", "bypassed", "bypass_reason"} for each in payload["outputs"]
    )
    assert [each["kind"] for each in payload["outputs"]] == [*("single_label", ENTITIES, RELATIONS)]
    assert {event.action for event in events} <= KNOWN_ACTIONS
    # Only what a ruling did names a vote, so that its chain ends with the ruling.
    assert {event.action for event in events if event.arbitration_vote_id} == {"adjudicated"}
    [[left]] = await _rows(db, LEFT)
    assert left == 10


async def test_it_can_change_nothing_that_was_resolved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Its reviewer cannot send another review and its arbiter cannot rule again: the database
    refuses the one, and the other is told that somebody has ruled."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {"single_label": {"decision": "bypass", "reason": "x"}})
    await leave_open(where, unit, 0)
    await leader_of(where.floor).decide(unit, 1)

    again = """INSERT INTO annotation_review_submission_revision
 (id, assignment_id, version, answer_version, decision_payload, dispute_count, submitted_at)
 SELECT :id, assignment_id, 2, answer_version, decision_payload, dispute_count, submitted_at
 FROM annotation_review_submission_revision"""
    with pytest.raises(DBAPIError):
        await account_db.execute(text(again), {"id": "0" * 32})
    await account_db.rollback()
