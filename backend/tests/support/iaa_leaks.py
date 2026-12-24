"""Looking for what a computation of the agreement may not tell (iaa-computing 8.1; Hard Rule 6)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskAnnotationAssignment
from tests.support.iaa_answers import AnsweredRound

__all__ = ["held", "identifiers", "numbers"]


def held(told: str, secrets: Sequence[str]) -> list[str]:
    """Return which of the secrets a text holds."""
    folded = told.casefold()
    return [each for each in secrets if each.casefold() in folded]


def numbers(values: Sequence[float | None]) -> list[str]:
    """Return the values that are long enough not to turn up by chance."""
    return sorted({str(value) for value in values if value is not None and len(str(value)) > 5})


async def identifiers(db: AsyncSession, made: AnsweredRound) -> list[str]:
    """Return every identifier that would point at an item, an answer or a person."""
    slots = await db.scalars(
        select(TaskAnnotationAssignment.id).where(
            TaskAnnotationAssignment.task_run_id == made.case.run_id
        )
    )
    people = [each for who in made.annotators.values() for each in (who.user_id, who.membership_id)]
    found: list[uuid.UUID] = [
        *made.items,
        *made.records.values(),
        *slots,
        *people,
        made.case.membership_id,
    ]
    await db.rollback()
    return [form for each in found for form in (str(each), each.hex)]
