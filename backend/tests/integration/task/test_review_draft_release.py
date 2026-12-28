"""A reviewer's unsent decisions end when the unit goes to somebody else (spec review-assignment
"審核員離開時待審的當下交給別人"; design D8).

The drafts are prepared until they can be saved (#1228), with markers that no response may carry.
"""

import uuid

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task import repository
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository import ReviewDraftRepository
from tests.support.review_floor import add_floor
from tests.support.review_units import add_review_draft, review_unit
from tests.support.task_members import impact_path, overview_path

pytestmark = pytest.mark.integration

JIA, YI = range(2)
MARK = "CANARY-draft"


async def _ended(db: AsyncSession) -> dict[uuid.UUID, bool]:
    await db.commit()
    draft = AnnotationReviewDraft
    rows = await db.execute(select(draft.id, draft.invalidated_at))
    return {draft_id: at is not None for draft_id, at in rows.tuples()}


@pytest.mark.parametrize("how", ["disabled", "removed"])
@pytest.mark.parametrize("others", [1, 0], ids=["another reviewer", "nobody else"])
async def test_only_the_drafts_on_units_that_go_are_ended(
    client: httpx.AsyncClient, account_db: AsyncSession, how: str, others: int
) -> None:
    """Scenario: 停用審核員時待審的交給別人, the draft; a unit that stays keeps its draft."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1 + others, pending=[JIA, JIA, JIA, *[YI] * others], slots=0
    )
    jia = floor.reviewers[JIA]
    going = [await add_review_draft(db, slot, jia, mark=MARK) for slot in floor.prepared[:2]]
    # Whoever changes a review that was sent has a draft on a unit that never moves.
    await review_unit(db, floor.prepared[2], jia)
    staying = [await add_review_draft(db, floor.prepared[2], jia, mark=MARK)]
    if others:
        yi = floor.reviewers[YI]
        staying.append(await add_review_draft(db, floor.prepared[3], yi, mark=MARK))

    sent = await (floor.remove(jia) if how == "removed" else floor.set_status(jia, how))

    assert sent.is_success, sent.text
    assert MARK not in sent.text
    assert await _ended(db) == dict.fromkeys(going, True) | dict.fromkeys(staying, False)
    assert await db.scalar(select(AnnotationReviewDraft.version).limit(1)) == 1


async def test_nothing_reads_a_draft(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """There is only a way to end them, and what a leader reads does not say that there is one."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[JIA], slots=0)
    jia, leader, task_id = floor.reviewers[JIA], floor.ready.leader, floor.ready.id
    paths = (overview_path(task_id), impact_path(task_id, jia))
    before = [(await leader.request("GET", path)).json()["data"] for path in paths]

    await add_review_draft(account_db, floor.prepared[0], jia, mark=MARK)

    assert [(await leader.request("GET", path)).json()["data"] for path in paths] == before
    offered = {name for name in vars(ReviewDraftRepository) if not name.startswith("_")}
    assert offered == {"add", "find", "invalidate", "update"}
    assert "AnnotationReviewDraft" not in vars(repository)
