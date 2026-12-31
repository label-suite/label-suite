"""The list of the exception pool as the task's detail shows it (spec 03-03 §最終例外池).

It is the list of the workspace (``repository/exceptions.py``) with the same number, order and rows,
and says of each who annotated, reviewed and ruled, why and when. A row has no answer and no key,
and no reason while the caller still has to annotate the item of the dataset himself. A project
leader who ruled is told by why he had to, and not by name.
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.schemas import PaginatedResponse
from app.modules.task.item_summary import RunItem
from app.modules.task.repository.exceptions import (
    ExceptionRepository,
    ExceptionRow,
    UnitPeople,
)
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.rulings import RulingCounts, RulingRepository, VoteNote
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas.exceptions import ExceptionPersonData
from app.modules.task.schemas.leader_rulings import FinalExceptionData
from app.modules.task.service.exception_items import person_data
from app.modules.task.service.exception_viewer import ExceptionViewerReader
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import annotator_names
from app.modules.task.work_states import RunType

__all__ = ["FinalExceptionService", "get_final_exception_service"]


class FinalExceptionService:
    """Answers for one granted project leader; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._leaders = ExceptionViewerReader(db)
        self._exceptions = ExceptionRepository(db)
        self._counts = RulingCounts(db)
        self._rulings = RulingRepository(db)
        self._viewers = ReviewViewerRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int
    ) -> PaginatedResponse[FinalExceptionData]:
        """Return one page of what is left to resolve, in the order of the workspace.

        Args:
            grant: The grant of a project leader.
            run_type: The stage; the two are never added up.
            limit: The page size, at most 100.
            offset: How many rows to skip; past the end the page is empty.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no run.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            total = await self._counts.open_exceptions([run_id])
            rows = await self._exceptions.page(run_id, limit, offset) if offset < total else []
            owed = await self._viewers.own_open_items(
                run_id, grant.principal.user_id, {each.dataset_item_id for each in rows}
            )
            people = await self._exceptions.people_of([each.id for each in rows])
            notes = await self._rulings.notes([each.id for each in rows])
            names = await self._names(run_id, rows, people)
            labels = await self._texts.labels(
                [RunItem(each.dataset_item_id, each.list_position) for each in rows],
                named=await shows_ids(
                    self._prepared, row.config_version_id, [each.assignment_id for each in rows]
                ),
            )
        return PaginatedResponse[FinalExceptionData](
            items=[
                _row(
                    each,
                    people[each.id],
                    notes[each.id],
                    names,
                    sample_id=labels[each.dataset_item_id],
                    is_blocked=each.dataset_item_id in owed,
                )
                for each in rows
            ],
            total=total,
            limit=limit,
            offset=offset,
        )

    async def _names(
        self,
        run_id: uuid.UUID,
        rows: Sequence[ExceptionRow],
        people: Mapping[uuid.UUID, UnitPeople],
    ) -> Mapping[tuple[uuid.UUID, uuid.UUID], ExceptionPersonData]:
        """Return what everybody is called on each item, as an exception that is opened has it."""
        item_ids = {each.dataset_item_id for each in rows}
        submitters = await self._viewers.submitters(run_id, item_ids)
        parts = {item_id: dict(submitters.get(item_id, {})) for item_id in item_ids}
        for each in rows:
            parts[each.dataset_item_id].update(people[each.id].users)
        found = await annotator_names(self._db, parts)
        return {place: person_data(named) for place, named in found.items()}


def _row(
    each: ExceptionRow,
    people: UnitPeople,
    note: VoteNote,
    names: Mapping[tuple[uuid.UUID, uuid.UUID], ExceptionPersonData],
    *,
    sample_id: str,
    is_blocked: bool,
) -> FinalExceptionData:
    item_id = each.dataset_item_id
    return FinalExceptionData(
        exception_id=each.id,
        sample_id=sample_id,
        output_type=each.output_key,
        annotator=names[item_id, people.annotator],
        reviewer=names[item_id, people.reviewer],
        ruled_as=note.ruled_as,
        arbiter=names[item_id, people.ruler] if note.ruled_as == "arbiter" else None,
        reason=None if is_blocked else note.reason,
        entered_at=note.ruled_at,
        is_blocked=is_blocked,
    )


def get_final_exception_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> FinalExceptionService:
    """FastAPI dependency: a ``FinalExceptionService`` over the request's session."""
    return FinalExceptionService(db)
