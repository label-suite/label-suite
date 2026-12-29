"""Searching an annotator's own items (spec 04-01 §篩選與搜尋; annotator-list-view D5, D6).

The database compares the prepared text, the place in the list and the status of the caller's
items; the time is compared here, on the clock of the device, so that both databases give the
same result. The order is always the one the run was drawn in. What cannot
be searched was never prepared, so looking for it is the same as looking for nothing
(Hard Rule 6).
"""

import logging
import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.item_summary import count_words
from app.modules.task.repository import AnnotatorShareRepository, ShareItemRow
from app.modules.task.repository.search_texts import Asked, SearchTextRepository
from app.modules.task.repository.slot_states import SlotState
from app.modules.task.search_rules import PageCut, RowRule

__all__ = [
    "FoundItems",
    "ItemSearch",
    "SearchTextsMissingError",
    "Wanted",
    "report_missing",
    "shows_ids",
]

FILL_COMMAND = "python -m app.scripts.fill_search_texts"

_log = logging.getLogger("app.modules.task.search_texts")


class SearchTextsMissingError(Exception):
    """Some of the caller's items have no prepared text, so a search would leave them out."""


def report_missing(config_version_id: uuid.UUID, items: int) -> None:
    """Log that ``items`` of somebody's items were not prepared, and what to do."""
    _log.error(
        "searchTexts=missing configVersion=%s items=%d run=%s",
        config_version_id,
        items,
        FILL_COMMAND,
    )


async def shows_ids(
    texts: SearchTextRepository, config_version_id: uuid.UUID, slots: Collection[uuid.UUID]
) -> bool:
    """Return whether a page shows its items by their ``id``: all of them or none.

    It was decided for the whole dataset version when the task was published. Items that were not
    prepared show their place, as if the ``id`` could not be used: the page goes on working, and
    the log says what to do. Looking at the whole version instead would make the time of the
    request tell about what others hold (Hard Rule 6).

    Args:
        texts: The prepared texts, in the caller's transaction.
        config_version_id: The settings frozen for the cycle.
        slots: The slots of the items on the page.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    named = (await texts.named_by_id(config_version_id, slots)).values()
    missing = sum(each is None for each in named)
    if missing:
        report_missing(config_version_id, missing)
    return all(named)


@dataclass(frozen=True, slots=True)
class Wanted:
    """What somebody searches for, and how their page writes it.

    Attributes:
        needle: The words, from ``needle_of``.
        zone: The time zone of the device.
        locale: The language of the page.
        state: Only the items in this state, or ``None`` for all of them.
    """

    needle: str = field(repr=False)
    zone: ZoneInfo
    locale: str
    state: SlotState | None


@dataclass(frozen=True, slots=True)
class FoundItems:
    """How many items match, and those of the page in list order."""

    total: int
    rows: Sequence[ShareItemRow]


class ItemSearch:
    """Finds what matches in one share; only reads, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._shares = AnnotatorShareRepository(db)
        self._texts = SearchTextRepository(db)

    async def find(
        self,
        share: ShareKey,
        config_version_id: uuid.UUID,
        wanted: Wanted,
        *,
        limit: int,
        offset: int,
    ) -> FoundItems:
        """Return one page of the matches and how many there are, in two statements.

        Args:
            share: The caller's part of a run.
            config_version_id: The settings frozen for its cycle.
            wanted: What is looked for.
            limit: The page size.
            offset: How many matches to skip.

        Raises:
            SearchTextsMissingError: The texts of the version are not all prepared. It is never
                answered with fewer items instead; the log says what to do.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        rule = RowRule.of(wanted.needle, locale=wanted.locale, zone=wanted.zone)
        asked = Asked(
            wanted.needle,
            count_words(wanted.locale),
            rule.states,
            with_time=rule.zone is not None,
            only=wanted.state,
        )
        page = PageCut[str](limit, offset)
        missing = 0
        for slot, submitted_at, is_prepared, matches in await self._texts.candidates(
            config_version_id, share, asked
        ):
            if not is_prepared:
                missing += 1
            elif matches or rule.is_in_time(submitted_at):
                page.add(slot)
        if missing:
            report_missing(config_version_id, missing)
            raise SearchTextsMissingError
        rows = await self._shares.rows_of([uuid.UUID(slot) for slot in page.rows])
        return FoundItems(page.total, rows)
