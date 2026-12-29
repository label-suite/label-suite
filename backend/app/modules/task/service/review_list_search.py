"""Searching a reviewer's review units (spec 04-01 §篩選與搜尋; reviewer-list-rows D8).

The database compares the prepared texts, the place, the state and who submitted a unit. Names,
codes and times are compared here, on the clock of the device, so that both databases give the same
result. Only what the row shows is ever compared: a code just where the page writes it, and an
answer or a number of the statistics never, because no statement reads one (Hard Rule 6).
"""

import uuid
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.item_summary import count_words, searchable
from app.modules.task.repository import AnnotationTaskRow, ReviewUnitRow
from app.modules.task.repository.reviewer_search import AskedUnits, ReviewerSearchRepository
from app.modules.task.review_branch import ReviewViewer
from app.modules.task.search_rules import (
    PageCut,
    RowRule,
    Search,
    annotator_words,
    unit_state_names,
)
from app.modules.task.service.item_search import SearchTextsMissingError, report_missing
from app.modules.task.service.member_directory import MemberAccount, accounts
from app.modules.task.work_states import ReviewUnitState

__all__ = ["FoundUnits", "ReviewUnitSearch", "WantedUnits"]

WITH_CODE = True
"""Whether a code that a row shows is searched as well (clarification A-1)."""

_STATES: tuple[ReviewUnitState, ...] = ("pending", "disputed", "finalized")


@dataclass(frozen=True, slots=True)
class WantedUnits:
    """What a reviewer searches for, and how his page writes it.

    Attributes:
        search: The words and the time zone of the device.
        locale: The language of the page.
        state: Only the units in this state, or ``None`` for all of them.
    """

    search: Search
    locale: str
    state: ReviewUnitState | None


@dataclass(frozen=True, slots=True)
class FoundUnits:
    """How many units match, and those of the page in list order."""

    total: int
    rows: Sequence[ReviewUnitRow]


@dataclass(frozen=True, slots=True)
class _People:
    """Whose units match by what the row writes for the annotator, as ``AskedUnits`` has them."""

    authors: frozenset[uuid.UUID]
    namesakes: Mapping[uuid.UUID, frozenset[uuid.UUID]]


class ReviewUnitSearch:
    """Finds what matches among one reviewer's units; only reads, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._units = ReviewerSearchRepository(db)

    async def find(
        self,
        viewer: ReviewViewer,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        wanted: WantedUnits,
        *,
        limit: int,
        offset: int,
    ) -> FoundUnits:
        """Return one page of the matches and how many there are.

        Args:
            viewer: The reviewer.
            row: The task as he sees it.
            run_id: The run.
            wanted: What is looked for.
            limit: The page size.
            offset: How many matches to skip.

        Raises:
            SearchTextsMissingError: The texts of his items are not all prepared. It is never
                answered with fewer units instead; the log says what to do.
            Exception: Whatever a read raises, unchanged.
        """
        needle = wanted.search.needle
        rule = RowRule.of(
            needle, locale=wanted.locale, zone=wanted.search.zone, names_of=unit_state_names
        )
        people = await self._people(viewer, run_id, needle, wanted.locale)
        asked = AskedUnits(
            needle,
            count_words(wanted.locale),
            [state for state in _STATES if state in rule.states],
            with_time=rule.zone is not None,
            only=wanted.state,
            authors=people.authors,
            namesakes=people.namesakes,
        )
        page = PageCut[str](limit, offset)
        missing = 0
        for unit, submitted_at, is_prepared, matches in await self._units.candidates(
            viewer, run_id, row.config_version_id, asked
        ):
            if not is_prepared:
                missing += 1
            elif matches or rule.is_in_time(submitted_at):
                page.add(unit)
        if missing:
            report_missing(row.config_version_id, missing)
            raise SearchTextsMissingError
        units = [uuid.UUID(unit) for unit in page.rows]
        rows = await self._units.rows_of(row.task_id, run_id, units) if units else []
        return FoundUnits(page.total, rows)

    async def _people(
        self, viewer: ReviewViewer, run_id: uuid.UUID, needle: str, locale: str
    ) -> _People:
        """Return whose name has the needle in it, and whose only together with his code.

        A deleted account is always written with its code. Any other is where somebody else of the
        same name submitted the item too, whether or not that unit is the reviewer's.
        """
        members = await self._units.authors(viewer, run_id)
        known = await accounts(self._db, set(members.values()))

        def is_in(person: MemberAccount, *, with_code: bool) -> bool:
            words = annotator_words(person.name, person.code, locale, with_code=with_code)
            return needle in searchable(words)

        authors, coded = set[uuid.UUID](), dict[uuid.UUID, MemberAccount]()
        for membership_id, user_id in members.items():
            person = known[user_id]
            if is_in(person, with_code=False):
                authors.add(membership_id)
            elif is_in(person, with_code=WITH_CODE):
                if person.name is None:
                    authors.add(membership_id)
                else:
                    coded[membership_id] = person
        return _People(frozenset(authors), await self._namesakes(viewer, run_id, coded))

    async def _namesakes(
        self, viewer: ReviewViewer, run_id: uuid.UUID, coded: Mapping[uuid.UUID, MemberAccount]
    ) -> Mapping[uuid.UUID, frozenset[uuid.UUID]]:
        """Return for each of these annotators the memberships of the others of his name."""
        if not coded:
            return {}
        members = await self._units.co_submitters(viewer, run_id, coded)
        known = await accounts(self._db, set(members.values()))
        by_name: defaultdict[str | None, list[tuple[uuid.UUID, uuid.UUID]]] = defaultdict(list)
        for membership_id, user_id in members.items():
            by_name[known[user_id].name].append((membership_id, user_id))
        others = {
            membership_id: frozenset(
                member for member, user_id in by_name[person.name] if user_id != person.id
            )
            for membership_id, person in coded.items()
        }
        return {membership_id: some for membership_id, some in others.items() if some}
