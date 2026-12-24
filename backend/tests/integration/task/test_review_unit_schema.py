"""What the database refuses about review units and drafts (annotation-review-assignment D1, D8).

Covers the spec ``database-migration`` scenario "不合理的審核單位存不進去". A refused CHECK is
matched by its name, which both tiers put in the message; a refused key only as an error.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain, write_scope
from tests.integration.review_rows import add_reviewer, draft_row, store, unit_row

pytestmark = pytest.mark.integration

UNIT = "annotation_review_unit"
DRAFT = "annotation_review_draft"


async def _scene(engine: AsyncEngine) -> tuple[WorkChain, uuid.UUID]:
    chain = await write_chain(engine, "review-schema@example.test", dataset=True)
    return chain, await add_reviewer(engine, chain.scope, "reviewer@example.test")


@pytest.mark.parametrize(
    ("values", "check"),
    [
        ({"review_version": 1, "reviewed_at": WHEN}, "reviewed_has_reviewer"),
        ({"reviewed_at": WHEN}, "reviewed_has_time"),
        ({"review_version": 1, "reviewer": True}, "reviewed_has_time"),
        ({"settled_at": WHEN}, "settled_was_reviewed"),
        ({"review_version": -1, "reviewed_at": WHEN, "reviewer": True}, "version_nonnegative"),
    ],
    ids=["no reviewer", "a time without a review", "no time", "settled unseen", "negative"],
)
async def test_a_unit_that_makes_no_sense_is_refused(
    work_engine: AsyncEngine, values: dict[str, Any], check: str
) -> None:
    chain, reviewer = await _scene(work_engine)
    if values.pop("reviewer", False):
        values["reviewer_membership_id"] = reviewer

    with pytest.raises(IntegrityError, match=check):
        await store(work_engine, UNIT, unit_row(chain, **values))


async def test_a_slot_has_one_unit_and_its_reviewer_belongs_to_the_task(
    work_engine: AsyncEngine,
) -> None:
    chain, reviewer = await _scene(work_engine)
    elsewhere = await write_scope(work_engine, "elsewhere@example.test", dataset=True)
    stranger = await add_reviewer(work_engine, elsewhere, "stranger@example.test")

    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await store(work_engine, UNIT, unit_row(chain, reviewer_membership_id=stranger))
    await store(work_engine, UNIT, unit_row(chain, reviewer_membership_id=reviewer))
    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await store(work_engine, UNIT, unit_row(chain))


async def test_a_reviewer_has_one_valid_draft_of_a_unit(work_engine: AsyncEngine) -> None:
    chain, reviewer = await _scene(work_engine)
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await store(work_engine, DRAFT, draft_row(chain, reviewer))
    await store(work_engine, UNIT, unit_row(chain, reviewer_membership_id=reviewer))
    await store(work_engine, DRAFT, draft_row(chain, reviewer))

    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await store(work_engine, DRAFT, draft_row(chain, reviewer))
    async with work_engine.begin() as conn:
        await conn.execute(update(AnnotationReviewDraft).values(invalidated_at=WHEN))
    await store(work_engine, DRAFT, draft_row(chain, reviewer))
