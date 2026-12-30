"""Raw rows of the table of the resolved exceptions, for the schema and migration tests.

They hang on a unit that ``write_undecided`` leaves to the project leader and go in with
``write_rows``, so nothing of the application stands between the write and the constraint.
"""

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from tests.integration.annotation_work_rows import WHEN
from tests.integration.review_rows import add_reviewer
from tests.integration.revision_rows import write_rows
from tests.integration.ruling_rows import (
    FINAL,
    STAMP,
    VOTE,
    Disputed,
    final_row,
    set_unit,
    vote_row,
    write_disputed,
)

RESOLUTION = "annotation_exception_resolution"
CUSTOM = {"value": {"paths": [["positive"]]}, "bypassed": False}


@dataclass(frozen=True)
class Undecided:
    """A unit with two items an arbiter took neither side of, their votes and who resolves them.

    The database does not look at the role, so any other member of the task serves as the leader.
    """

    unit: Disputed
    votes: tuple[uuid.UUID, uuid.UUID]
    leader: uuid.UUID


async def write_undecided(engine: AsyncEngine, name: str) -> Undecided:
    """Write a unit of a task of its own that was ruled on and waits for the project leader."""
    unit = await write_disputed(engine, name)
    leader = await add_reviewer(engine, unit.chain.scope, f"{name}-leader@example.test")
    votes = [vote_row(unit, number, choice="neither") for number in (1, 2)]
    async with engine.begin() as conn:
        await write_rows(conn, VOTE, votes)
        await set_unit(conn, unit, ruled_at=STAMP, ruled_by_membership_id=unit.arbiter)
    return Undecided(unit, (votes[0]["id"], votes[1]["id"]), leader)


def resolution_row(left: Undecided, item: int = 0, **overrides: Any) -> dict[str, Any]:
    """Return the first resolution of the ``item``-th item, which takes the annotator's side."""
    chain = left.unit.chain
    return {
        "id": uuid.uuid4(),
        "task_id": chain.scope.task_id,
        "run_id": chain.run_id,
        "assignment_id": chain.assignment_id,
        "vote_id": left.votes[item],
        "batch_no": 1,
        "action": "annotator",
        "reason": "",
        "custom_answer": None,
        "request_digest": "0" * 64,
        "resolved_by_membership_id": left.leader,
        "resolved_at": WHEN,
    } | overrides


async def resolve(conn: AsyncConnection, left: Undecided) -> None:
    """Resolve both items as the program does: one by one, and the last settles the unit."""
    await write_rows(conn, RESOLUTION, [resolution_row(left)])
    await write_rows(conn, RESOLUTION, [resolution_row(left, 1, batch_no=2, action="exclude")])
    await set_unit(conn, left.unit, settled_at=STAMP)
    await write_rows(conn, FINAL, [final_row(left.unit)])
