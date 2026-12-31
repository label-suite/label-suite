"""The program of before (#1517) on data in which a project leader ruled (leader-rulings L4).

Its statements are written out here and nothing goes through a repository of this version, so that
the test does not change with the program. It has to read every row, and what it cannot know is
written down: it takes every ruling for an arbiter's.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.exceptions import MARKED, answered
from tests.support.leader_rulings import let_arbitrate, ruler_of
from tests.support.review_sending import ONE, kept
from tests.support.ruling import ENTITIES, RELATIONS, court, marked_court, span

pytestmark = pytest.mark.integration

STATES = """SELECT assignment_id, CASE WHEN review_version = 0 THEN 'pending'
 WHEN settled_at IS NULL THEN 'disputed' ELSE 'finalized' END AS state,
 ruled_at IS NOT NULL AS ruled
 FROM annotation_review_unit"""
VOTES = """SELECT id, output_key, item_key, choice, reason FROM annotation_arbitration_vote
 WHERE assignment_id = :unit ORDER BY item_no"""
FINAL = "SELECT payload FROM annotation_final_answer WHERE assignment_id = :unit"
EVENTS = """SELECT action, actor_task_role, output_key, arbitration_vote_id
 FROM annotation_history_event WHERE assignment_id = :unit ORDER BY event_no"""
LEFT = """SELECT annotation_arbitration_vote.id FROM annotation_arbitration_vote
 WHERE choice = 'neither' AND NOT EXISTS (SELECT 1 FROM annotation_exception_resolution
 WHERE annotation_exception_resolution.vote_id = annotation_arbitration_vote.id)"""
KNOWN_BASIS = {
    *("arbitration_annotator", "arbitration_reviewer"),
    *("exception_annotator", "exception_reviewer", "exception_custom"),
}
"""What the contract of that version already had."""


async def _rows(db: AsyncSession, statement: str, unit: uuid.UUID | None = None) -> list[Any]:
    """Return what a statement of that version reads; SQLite keeps an identifier as text."""
    key = unit if unit is None or db.get_bind().dialect.name != "sqlite" else unit.hex
    found = list(await db.execute(text(statement), {} if unit is None else {"unit": key}))
    await db.commit()
    return found


async def test_it_reads_what_a_leader_ruled_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 前一版的程式讀得了負責人裁定過的單位: one that is settled and one that waits for
    the pool, beside one an arbiter ruled on in the same way."""
    db = account_db
    where = await marked_court(client, db, [MARKED] * 3)
    his, settled, waiting = where.floor.slots
    changed = {**answered(ENTITIES, {"spans": [span("Rome")]}), "decision": "modify"}
    bypass = {"decision": "bypass", "reason": "x"}
    for unit in where.floor.slots:
        await where.jia.sent(unit, {ENTITIES: changed | {"reason": "x"}, RELATIONS: bypass})
    told = (await where.arbiter.unit(his))["arbitration"]["items"]
    same = [{"outputType": e["outputType"], "itemKey": e["itemKey"]} for e in told]
    await where.settle(his, *(each | {"choice": "annotator", "reason": ""} for each in same))
    await let_arbitrate(where.floor)
    ruler = ruler_of(where.floor)
    await ruler.rule(settled, "annotator")
    await ruler.rule(waiting, "annotator", "neither")

    states = {row.state for row in await _rows(db, STATES)}
    votes = {unit: await _rows(db, VOTES, unit) for unit in where.floor.slots}
    finals = {unit: await _rows(db, FINAL, unit) for unit in where.floor.slots}
    events = await _rows(db, EVENTS, settled)
    left = await _rows(db, LEFT)

    assert states == {"finalized", "disputed"}
    [mine], [other] = finals[settled], finals[his]
    payload = json.loads(mine.payload) if isinstance(mine.payload, str) else mine.payload
    # Word for word what an arbiter's ruling leaves: it cannot tell the two apart.
    assert mine.payload == other.payload
    assert set(payload["basis"]) == {"arbitration_annotator"} <= KNOWN_BASIS
    assert finals[waiting] == []
    assert [vote[1:] for vote in votes[settled]] == [vote[1:] for vote in votes[his]]
    assert {(event.action, event.actor_task_role) for event in events} == {
        *(("submitted", "annotator"), ("modified", "reviewer"), ("bypassed", "reviewer")),
        ("adjudicated", "project_leader"),
    }
    assert {row.id for row in left} == {
        vote.id for vote in votes[waiting] if vote.choice == "neither"
    }
    assert len(left) == len(votes[waiting]) - 1


async def test_what_it_writes_is_an_arbiters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario: it does not name the column it does not know."""
    db = account_db
    where = await court(client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: {"decision": "bypass", "reason": "x"}})
    [stored], [review] = (await kept(db)).units, (await kept(db)).revisions
    values = {
        "id": uuid.uuid4(),
        "task_id": stored.task_id,
        "run_id": stored.run_id,
        "assignment_id": unit,
        "review_id": review.id,
        "member": where.arbiter.member,
    }
    if db.get_bind().dialect.name == "sqlite":
        values = {name: value.hex for name, value in values.items()}

    await db.execute(
        text(
            """INSERT INTO annotation_arbitration_vote (id, task_id, run_id, assignment_id,
 review_revision_id, item_no, output_key, item_key, item_digest, choice, reason,
 ruled_by_membership_id, ruled_at) VALUES (:id, :task_id, :run_id, :assignment_id, :review_id, 1,
 'single_label', 'whole', '0000000000000000000000000000000000000000000000000000000000000000',
 'reviewer', '', :member, '2026-12-31 08:00:00')"""
        ),
        values,
    )
    await db.commit()

    assert [each.ruled_as for each in (await kept(db)).votes] == ["arbiter"]
