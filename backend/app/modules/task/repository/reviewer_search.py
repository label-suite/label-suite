"""Searching the review units of one reviewer (repository layer; reviewer-list-rows D7, D8).

Every statement starts from the units ``reviewer_share`` says are his and looks everything else up
by whole keys, never by a join, so none takes longer in a larger run while PostgreSQL has no
statistics of it. Which names, words and times have what is looked for in them is decided by the
caller; an answer is not read, so there is no way to search for one (Hard Rule 6).
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, NamedTuple

from sqlalchemy import (
    CTE,
    ColumnElement,
    Integer,
    String,
    and_,
    case,
    cast,
    exists,
    false,
    func,
    literal_column,
    null,
    or_,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.item_summary import CountWords
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskItemSearchText,
    TaskMembership,
)
from app.modules.task.repository.review_units import (
    AUTHOR,
    LIST_POSITION,
    SLOT_NO,
    ReviewUnitRow,
    ReviewUnitState,
    in_state,
    review_units,
)
from app.modules.task.repository.review_viewers import of_submission
from app.modules.task.repository.reviewer_share import share_of
from app.modules.task.repository.search_texts import is_in_text, is_sqlite, prepared_text_has
from app.modules.task.review_branch import ReviewViewer

__all__ = ["AskedUnits", "ReviewerSearchRepository", "UnitCandidate"]


@dataclass(frozen=True, slots=True)
class AskedUnits:
    """What to look for among a reviewer's units, beside what only the caller can compare.

    Attributes:
        needle: From ``needle_of``; no character stands for others.
        words: The words of a summary that is a count, in the language of the page.
        states: The states whose words have the needle in them.
        with_time: Whether every unit may match by the time it was submitted.
        only: Only the units in this state, or ``None`` for all of them.
        authors: Whoever has the needle in his name; all his units match.
        namesakes: Whoever has it only with his code, by membership, with the memberships of the
            others of his name: a unit matches where one of them submitted the item too.
    """

    needle: str = field(repr=False)
    words: CountWords
    states: Collection[ReviewUnitState]
    with_time: bool
    only: ReviewUnitState | None
    authors: Collection[uuid.UUID]
    namesakes: Mapping[uuid.UUID, Collection[uuid.UUID]]


class UnitCandidate(NamedTuple):
    """A unit that matches, may match by its time, or whose item was not prepared.

    A reviewer can have tens of thousands, so its ID is left as the text the database gave.
    """

    unit: str
    submitted_at: datetime | None
    is_prepared: bool
    matches: bool


def _on_the_same_item() -> ColumnElement[bool]:
    """Return the condition of the slots of a unit's item that were not excluded."""
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    is_excluded = exists().where(TaskAnnotationExclusion.assignment_id == slot.id)
    return and_(
        slot.task_run_id == unit.run_id,
        slot.dataset_item_id == unit.dataset_item_id,
        ~is_excluded.correlate(slot),
    )


def _is_shown_with_code(others: Collection[uuid.UUID]) -> ColumnElement[bool]:
    """Return whether one of ``others`` submitted the item of a unit too.

    They are counted, because PostgreSQL would make a join of ``EXISTS`` (``reviewer_share``).
    """
    author = of_submission(AnnotationRecord.author_membership_id)
    found = (
        select(func.count())
        .select_from(TaskAnnotationAssignment)
        .where(_on_the_same_item(), author.in_(others))
        .correlate(AnnotationReviewUnit)
        .scalar_subquery()
    )
    return found > 0


def _is_by(asked: AskedUnits) -> ColumnElement[bool]:
    """Return whether the needle is in what the row writes for the annotator."""
    ways: list[ColumnElement[bool]] = [
        and_(AUTHOR == author, _is_shown_with_code(others))
        for author, others in asked.namesakes.items()
    ]
    if asked.authors:
        ways.append(AUTHOR.in_(asked.authors))
    return or_(false(), *ways)


class ReviewerSearchRepository:
    """Compares the units of one reviewer; never commits.

    Every method passes a failed read on unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def authors(self, viewer: ReviewViewer, run_id: uuid.UUID) -> dict[uuid.UUID, uuid.UUID]:
        """Return the account of everybody who submitted one of the reviewer's units.

        Nobody else of the task is read, so whoever left it makes this take no longer.

        Args:
            viewer: The reviewer.
            run_id: The run.

        Returns:
            The account of each membership.
        """
        units = select(AUTHOR.label("author")).where(AnnotationReviewUnit.run_id == run_id)
        share = share_of(viewer, units).subquery("share")
        found = await self._session.scalars(select(share.c.author).distinct())
        return await self._accounts([each for each in found if each is not None])

    async def co_submitters(
        self, viewer: ReviewViewer, run_id: uuid.UUID, authors: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, uuid.UUID]:
        """Return the account of everybody who submitted an item together with some annotators.

        Args:
            viewer: The reviewer.
            run_id: The run.
            authors: The annotators, by membership; only their units among the reviewer's count.

        Returns:
            The account of each membership, theirs too.
        """
        # One text for each unit: with a row for each slot it would have to be a join.
        author = of_submission(AnnotationRecord.author_membership_id)
        together = (
            select(func.aggregate_strings(cast(author, String), ","))
            .select_from(TaskAnnotationAssignment)
            .where(_on_the_same_item())
            .correlate(AnnotationReviewUnit)
            .scalar_subquery()
        )
        units = select(together.label("together")).where(
            AnnotationReviewUnit.run_id == run_id, AUTHOR.in_(authors)
        )
        share = share_of(viewer, units).subquery("share")
        found = await self._session.scalars(select(share.c.together).distinct())
        return await self._accounts({uuid.UUID(each) for some in found for each in some.split(",")})

    async def _accounts(self, members: Collection[uuid.UUID]) -> dict[uuid.UUID, uuid.UUID]:
        rows = await self._session.execute(
            select(TaskMembership.id, TaskMembership.user_id).where(TaskMembership.id.in_(members))
        )
        return {membership_id: user_id for membership_id, user_id in rows}

    async def candidates(
        self,
        viewer: ReviewViewer,
        run_id: uuid.UUID,
        config_version_id: uuid.UUID,
        asked: AskedUnits,
    ) -> Sequence[UnitCandidate]:
        """Return the reviewer's units that may match, in list order, and all not prepared.

        Args:
            viewer: The reviewer.
            run_id: The run.
            config_version_id: The version frozen for the run's cycle.
            asked: What is looked for.
        """
        unit = AnnotationReviewUnit
        submitted_at = self._submitted_at() if asked.with_time else null()
        columns: list[ColumnElement[Any]] = [
            unit.assignment_id.label("unit"),
            unit.dataset_item_id.label("item"),
            LIST_POSITION,
            SLOT_NO,
            submitted_at.label("submitted_at"),
            or_(false(), *(in_state(state) for state in asked.states)).label("has_state"),
            _is_by(asked).label("has_name"),
            (in_state(asked.only) if asked.only is not None else unit.run_id == run_id).label(
                "is_asked_for"
            ),
        ]
        if not is_sqlite(self._session):
            columns.append(self._facts_of(config_version_id, asked).label("facts"))
        # Looked at once: without this PostgreSQL would look everything up again for each place
        # below that names it.
        share = (
            share_of(viewer, select(*columns).where(unit.run_id == run_id))
            .cte("share")
            .prefix_with("MATERIALIZED")
        )
        found = select(cast(share.c.unit, String)).select_from(share)
        if is_sqlite(self._session):
            compared = self._compared(config_version_id, asked, share)
            found = found.outerjoin(compared, compared.c.item == share.c.item)
            facts = compared.c.facts
        else:
            facts = share.c.facts
        place = cast(share.c[LIST_POSITION.name], String)
        matches = or_(
            facts >= _HAS_IT,
            share.c.has_state,
            share.c.has_name,
            and_(facts % _HAS_IT == 0, is_in_text(self._session, place, asked.needle)),
        )
        wanted = or_(matches, share.c.submitted_at.is_not(None))
        rows = await self._session.execute(
            found.add_columns(
                share.c.submitted_at, facts.is_not(None), case((matches, True), else_=False)
            )
            .where(or_(facts.is_(None), and_(wanted, share.c.is_asked_for)))
            .order_by(share.c[LIST_POSITION.name], share.c[SLOT_NO.name])
        )
        return [UnitCandidate(*row) for row in rows]

    async def rows_of(
        self, task_id: uuid.UUID, run_id: uuid.UUID, units: Collection[uuid.UUID]
    ) -> list[ReviewUnitRow]:
        """Return some units of the run in list order, for whoever knows that they are his."""
        rows = await self._session.execute(
            review_units(task_id, run_id).where(AnnotationReviewUnit.assignment_id.in_(units))
        )
        return [ReviewUnitRow(*row) for row in rows]

    @staticmethod
    def _submitted_at() -> ColumnElement[datetime | None]:
        unit = AnnotationReviewUnit
        return (
            select(AnnotationRecord.submitted_at)
            .where(
                AnnotationRecord.run_id == unit.run_id,
                AnnotationRecord.assignment_id == unit.assignment_id,
                AnnotationRecord.status == constant("submitted"),
                # As in ``review_units``: SQLite needs it to use the index.
                AnnotationRecord.status != constant("abandoned"),
            )
            .correlate(unit)
            .scalar_subquery()
        )

    def _facts(self, asked: AskedUnits) -> ColumnElement[int]:
        """Return what a prepared text says in one number: ``_HAS_IT``, and 1 for a shown ``id``."""
        has_it = prepared_text_has(self._session, asked.needle, asked.words)
        named = case((TaskItemSearchText.named_by_id, 1), else_=0)
        return case((has_it, _HAS_IT), else_=0) + named

    @staticmethod
    def _is_text_of(config_version_id: uuid.UUID, item: ColumnElement[uuid.UUID]) -> Any:
        """Return the condition that finds an item's text; the function as in ``prepared_text``."""
        text = TaskItemSearchText
        version = func.coalesce(text.config_version_id, text.config_version_id)
        return and_(text.dataset_item_id == item, version == config_version_id)

    def _facts_of(self, config_version_id: uuid.UUID, asked: AskedUnits) -> ColumnElement[int]:
        """Return the facts of a unit's item; ``NULL`` when it was not prepared."""
        unit = AnnotationReviewUnit
        return (
            select(self._facts(asked))
            .where(self._is_text_of(config_version_id, unit.dataset_item_id.expression))
            .correlate(unit)
            .scalar_subquery()
        )

    def _compared(self, config_version_id: uuid.UUID, asked: AskedUnits, share: CTE) -> CTE:
        """Return the facts of the items of a share on SQLite, read in the order they are stored in.

        As ``SearchTextRepository`` does for an annotator: the key gives the rows without reading
        a text, and reading them in the order of the list takes several times as long.
        """
        text = TaskItemSearchText
        row = literal_column(f"{text.__tablename__}.rowid", Integer)
        rows = (
            select(row)
            .select_from(share)
            .outerjoin(text, self._is_text_of(config_version_id, share.c.item))
        )
        return (
            select(text.dataset_item_id.label("item"), self._facts(asked).label("facts"))
            .where(row.in_(rows.correlate(None)))
            .cte("compared")
            .prefix_with("MATERIALIZED")
        )


_HAS_IT = 2
