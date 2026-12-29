"""Raw rows of the two tables of a ruling, for the schema and migration tests.

They hang on a reviewed unit of ``review_rows`` and go in with ``write_rows``, so nothing of the
application stands between the write and the constraint under test.
"""

import hashlib
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain
from tests.integration.review_rows import add_reviewer, revision_row, store, unit_row
from tests.integration.revision_rows import write_rows

UNIT = "annotation_review_unit"
REVIEW = "annotation_review_submission_revision"
VOTE = "annotation_arbitration_vote"
FINAL = "annotation_final_answer"
STAMP = WHEN.replace(tzinfo=None).isoformat(" ", timespec="microseconds")


@dataclass(frozen=True)
class Disputed:
    """A unit that was reviewed once and is in dispute, and who may rule on it."""

    chain: WorkChain
    reviewer: uuid.UUID
    arbiter: uuid.UUID
    review_id: uuid.UUID


async def write_disputed(engine: AsyncEngine, name: str) -> Disputed:
    """Write a unit of a task of its own with the one review that was sent."""
    chain = await write_chain(engine, f"{name}@example.test", dataset=True)
    reviewer = await add_reviewer(engine, chain.scope, f"{name}-reviewer@example.test")
    arbiter = await add_reviewer(engine, chain.scope, f"{name}-arbiter@example.test")
    unit = unit_row(chain, reviewer_membership_id=reviewer, review_version=1, reviewed_at=WHEN)
    review = revision_row(chain, dispute_count=1)
    await store(engine, UNIT, unit)
    await store(engine, REVIEW, review)
    return Disputed(chain, reviewer, arbiter, review["id"])


def vote_row(unit: Disputed, item_no: int = 1, **overrides: Any) -> dict[str, Any]:
    """Return the ruling on the ``item_no``-th item of the unit."""
    key = overrides.pop("item_key", f'["item",{item_no}]')
    return {
        "id": uuid.uuid4(),
        "task_id": unit.chain.scope.task_id,
        "run_id": unit.chain.run_id,
        "assignment_id": unit.chain.assignment_id,
        "review_revision_id": unit.review_id,
        "item_no": item_no,
        "output_key": "single_label",
        "item_key": key,
        "item_digest": hashlib.sha256(key.encode()).hexdigest(),
        "choice": "reviewer",
        "reason": "",
        "ruled_by_membership_id": unit.arbiter,
        "ruled_at": WHEN,
    } | overrides


def final_row(unit: Disputed, **overrides: Any) -> dict[str, Any]:
    """Return the final answer of the unit."""
    return {
        "assignment_id": unit.chain.assignment_id,
        "payload": {"outputs": []},
        "settled_at": WHEN,
    } | overrides


async def set_unit(
    conn: AsyncConnection, unit: Disputed, **values: uuid.UUID | str | int | None
) -> None:
    """Change columns of the unit; a time is given as ``STAMP``."""
    # The two databases want a time and an identifier in different forms, so both are written out.
    sqlite = conn.dialect.name == "sqlite"

    def spelt(value: uuid.UUID | str | int | None) -> str:
        if value is None or isinstance(value, int):
            return "NULL" if value is None else str(value)
        if isinstance(value, uuid.UUID):
            return f"'{value.hex}'"
        return f"'{value}'" if sqlite else f"'{value}+00'"

    changes = ", ".join(f"{name} = {spelt(value)}" for name, value in values.items())
    key = spelt(unit.chain.assignment_id)
    await conn.execute(text(f"UPDATE {UNIT} SET {changes} WHERE assignment_id = {key}"))  # noqa: S608


async def rule(conn: AsyncConnection, unit: Disputed, *, settle: bool) -> None:
    """Rule on the unit as the program does: the vote, the unit and, at the end, the answer."""
    choice = "reviewer" if settle else "neither"
    await write_rows(conn, VOTE, [vote_row(unit, choice=choice)])
    settled = {"settled_at": STAMP} if settle else {}
    await set_unit(conn, unit, ruled_at=STAMP, ruled_by_membership_id=unit.arbiter, **settled)
    if settle:
        await write_rows(conn, FINAL, [final_row(unit)])


async def review_again(conn: AsyncConnection, unit: Disputed) -> None:
    """Send another review the way the program before the rulings does it.

    First the review, then the unit, in one transaction and without looking for a ruling.
    """
    await write_rows(conn, REVIEW, [revision_row(unit.chain, 2, dispute_count=0)])
    await set_unit(conn, unit, review_version=2, reviewed_at=STAMP, settled_at=STAMP)
