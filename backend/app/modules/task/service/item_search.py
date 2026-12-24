"""Searching an annotator's own items (spec 04-01 §篩選與搜尋; annotator-list-view D5, D6).

The database says which of the caller's items have the words in their prepared text. The status,
the time and the place in the list are compared here, for every item of the share, so that both
databases give the same result and the order is always the one the run was drawn in. What cannot
be searched was never prepared, so looking for it is the same as looking for nothing
(Hard Rule 6).
"""

import logging
import uuid
from dataclasses import dataclass, field
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.item_summary import count_words
from app.modules.task.repository import AnnotatorShareRepository
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.repository.slot_states import SlotState
from app.modules.task.search_rules import PageCut, RowRule

__all__ = ["ItemSearch", "SearchTextsMissingError", "Wanted", "report_missing"]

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
    ) -> PageCut:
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
        words = count_words(wanted.locale)
        found = await self._texts.matching(config_version_id, share, wanted.needle, words)
        rule = RowRule.of(
            wanted.needle,
            locale=wanted.locale,
            zone=wanted.zone,
            by_position=not found.named,
        )
        page = PageCut(limit, offset)
        missing = -found.prepared
        async for row in self._shares.light_rows(share):
            missing += 1
            if wanted.state in (None, row.state) and (
                row.item_id in found.items or rule.matches(row)
            ):
                page.add(row)
        if missing:
            report_missing(config_version_id, missing)
            raise SearchTextsMissingError
        return page
