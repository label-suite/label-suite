"""Which arbiters can be used, with whom a unit is asked about (spec 03-03 §負責人裁定).

A project leader rules where none of them can. Who is ready to review is said by ``ready_roster``;
this is apart from it, because an annotator's submission asks for the roster too, and nothing he
does may lead to who arbitrates what. It only reads.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository.arbitration_rules import MOST_PARTIES, Arbiters
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.service.ready_roster import ready_roster

__all__ = ["ready_arbiters"]


async def ready_arbiters(db: AsyncSession, task_id: uuid.UUID) -> Arbiters:
    """Return the arbiters of the task who can be used, with every membership they had in it.

    Read it again for every decision, as ``ready_roster``. It sends four statements at most.

    Raises:
        Exception: Whatever a read raises, unchanged.
    """
    roster = await db.run_sync(ready_roster, task_id)
    # An account that is on the roster twice is one person.
    found = {row.user_id: row.membership_id for row in roster if row.arbiter}
    if len(found) > MOST_PARTIES:
        return Arbiters(len(found), ())
    viewers = ReviewViewerRepository(db)
    return Arbiters(
        len(found), tuple([await viewers.viewer(task_id, *person) for person in found.items()])
    )
