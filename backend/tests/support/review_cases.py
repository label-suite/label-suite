"""Loads the cases of ``volume_cases.py`` that a reviewer is measured in (#1228, #1350)."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.large_rulings import RESOLVED_FROM, Rulings
from tests.support.review_run_volume import add_large_review
from tests.support.volume_cases import Case

__all__ = ["load_review"]


async def load_review(db: AsyncSession, case: Case, user_id: uuid.UUID) -> list[str]:
    """Write a case of reviews; return what the script takes of it."""
    if case.elsewhere:
        other = await add_user(db, email="elsewhere@example.com", plain=None)
        items = case.elsewhere // 3
        await add_large_review(
            db,
            other.id,
            items=items,
            reviewers=1,
            per_item=3,
            trial=True,
            open_items=items,
            excluded=items,
        )
    if case.ruled_elsewhere:
        other, many = (
            await add_user(db, email="ruled@example.com", plain=None),
            case.ruled_elsewhere,
        )
        all_of_them = Rulings(settled=many)
        await add_large_review(
            db, other.id, items=many, reviewers=10, settled=many, rulings=all_of_them
        )
    if case.resolved_elsewhere:
        other, many = (
            await add_user(db, email="resolved@example.com", plain=None),
            case.resolved_elsewhere,
        )
        # The first units, which ``RESOLVED_FROM`` passes over, stay open there.
        left = Rulings(left=many + RESOLVED_FROM, resolved=many)
        await add_large_review(
            db,
            other.id,
            items=many + RESOLVED_FROM,
            reviewers=10,
            disputed=many + RESOLVED_FROM,
            rulings=left,
        )
    review = await add_large_review(
        db,
        user_id,
        items=case.items,
        reviewers=case.reviewers,
        settled=case.settled,
        disputed=case.disputed,
        per_item=case.per_item,
        trial=case.trial or case.per_item > 1,
        left=case.left,
        large=case.large_answers,
        open_items=case.open_items,
        excluded=case.excluded,
        rulings=case.rulings,
    )
    if case.leads:
        await add_membership(
            db, task_id=review.task_id, user_id=user_id, task_role="project_leader"
        )
        await db.commit()
    return [str(each) for each in (*review.last, *review.many)]
