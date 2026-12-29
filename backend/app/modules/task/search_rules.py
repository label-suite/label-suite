"""When an item of a list matches a search, beside the texts the database compares.

Spec 04-01 §篩選與搜尋 第 17、22 條 (Q54). The database compares the texts, the places and
the states; which words a state has on the page, the time on the clock of the device, the count
and the page are decided here, so that both databases give the same answer. Pure
functions; they never see a column, an answer or somebody else's item (Hard Rule 6).
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from functools import cache
from zoneinfo import ZoneInfo, available_timezones

from app.modules.task.item_summary import searchable

__all__ = [
    "SEARCH_MAX_LENGTH",
    "TIME_ZONE_MAX_LENGTH",
    "PageCut",
    "RowRule",
    "Search",
    "item_status_names",
    "known_zone",
    "needle_of",
    "written_time",
]

SEARCH_MAX_LENGTH = 200
"""The most code points somebody may search for, without the blanks around them."""

TIME_ZONE_MAX_LENGTH = 64
"""The most characters the name of a time zone may have."""

_STATUS_NAMES: Mapping[str, Mapping[str, str]] = {
    "zh-TW": {"submitted": "已送出", "draft": "已儲存", "pending": "待處理"},
    "en": {"submitted": "Submitted", "draft": "Saved", "pending": "Pending"},
}
"""The words of the page, by slot state; ``tests/contracts/test_list_labels.py`` compares them."""


@dataclass(frozen=True, slots=True)
class Search:
    """What somebody typed, from ``needle_of``, and the time zone of their device."""

    needle: str = field(repr=False)
    zone: ZoneInfo


_PART_OF_A_TIME = re.compile(r"[0-9: -]+")


def item_status_names(locale: str) -> Mapping[str, str]:
    """Return what the page calls each slot state of an annotator's own items.

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    return _STATUS_NAMES[locale]


def needle_of(typed: str | None) -> str | None:
    """Return what to look for, written like the stored texts, or ``None`` for no search."""
    return searchable((typed or "").strip()) or None


@cache
def _zone_names() -> frozenset[str]:
    return frozenset(available_timezones())


def known_zone(name: str) -> ZoneInfo | None:
    """Return the time zone of a name a browser may report, an old one too, or ``None``."""
    # Asking ZoneInfo alone would open whatever file the name leads to.
    return ZoneInfo(name) if name in _zone_names() else None


def written_time(instant: datetime, zone: ZoneInfo) -> str:
    """Write a time as the list does: ``YYYY-MM-DD HH:mm`` on the clock of ``zone`` then."""
    return instant.astimezone(zone).strftime("%Y-%m-%d %H:%M")


@dataclass(frozen=True, slots=True)
class RowRule:
    """What of a row is compared beside its prepared text.

    Attributes:
        needle: From ``needle_of``.
        states: The slot states whose words on the page have the needle in them.
        zone: The time zone of the device, or ``None`` when no time is ever written like this.
    """

    needle: str = field(repr=False)
    states: frozenset[str]
    zone: ZoneInfo | None

    @classmethod
    def of(cls, needle: str, *, locale: str, zone: ZoneInfo) -> "RowRule":
        """Prepare the rule once for all items.

        Args:
            needle: From ``needle_of``.
            locale: The language the page shows the status in.
            zone: The time zone of the device.
        """
        names = item_status_names(locale).items()
        return cls(
            needle=needle,
            states=frozenset(state for state, name in names if needle in searchable(name)),
            zone=zone if _PART_OF_A_TIME.fullmatch(needle) else None,
        )

    def is_in_time(self, submitted_at: datetime | None) -> bool:
        """Return whether the time an item was submitted has the needle in it on the page."""
        return (
            self.zone is not None
            and submitted_at is not None
            and self.needle in written_time(submitted_at, self.zone)
        )


class PageCut[Row]:
    """Counts the matches and keeps those of one page, in the order they are added.

    Args:
        limit: The page size.
        offset: How many matches come before the page.
    """

    def __init__(self, limit: int, offset: int) -> None:
        self._limit = limit
        self._offset = offset
        self.total = 0
        self.rows: list[Row] = []

    def add(self, row: Row) -> None:
        """Count a match and keep it when it is on the page."""
        if self._offset <= self.total < self._offset + self._limit:
            self.rows.append(row)
        self.total += 1
