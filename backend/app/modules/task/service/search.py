"""Expanding a task-list keyword into match sets (task-list design 決策 3; D15, D16).

The keyword is trimmed and lower-cased, then matched as a substring, column by column:
each status, each annotation stage (a draft's "no list yet" included) and each output
type matches by its internal value or by its display text in the request's language. The
other language's text is never compared and words are never joined across columns. The
task name is compared in SQL through ``pattern``.
"""

from dataclasses import dataclass

from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.statuses import (
    ANNOTATION_STAGES,
    TASK_STATUSES,
    TaskStatus,
    no_list_yet_name,
    stage_name,
    status_name,
    statuses_in_stage,
)

__all__ = ["LIKE_ESCAPE", "KeywordMatch", "build_keyword_match"]

LIKE_ESCAPE = "\\"
"""The escape character ``pattern`` uses; the ``LIKE`` must declare it."""


@dataclass(frozen=True)
class KeywordMatch:
    """What a keyword matches; a task matches when any one of the three holds.

    Attributes:
        pattern: ``%keyword%`` for a ``lower(name) LIKE`` with ``LIKE_ESCAPE``, lower-cased,
            with ``%``, ``_`` and the backslash escaped.
        statuses: The statuses whose value, display text, stage value or stage text
            contains the keyword.
        output_types: The output-type keys whose key or display name contains it.
    """

    pattern: str
    statuses: frozenset[TaskStatus]
    output_types: frozenset[str]


def _contains(value: str) -> str:
    escaped = (
        value.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", f"{LIKE_ESCAPE}%")
        .replace("_", f"{LIKE_ESCAPE}_")
    )
    return f"%{escaped}%"


def _hits(needle: str, *texts: str) -> bool:
    return any(needle in text.lower() for text in texts)


def build_keyword_match(
    keyword: str | None, locale: str, catalog: OutputTypeCatalog
) -> KeywordMatch | None:
    """Expand ``keyword`` for one language; a pure function.

    Args:
        keyword: The raw keyword; ``None`` or only whitespace is no keyword.
        locale: The request's resolved language (``zh-TW`` or ``en``).
        catalog: The output-type catalog to match against.

    Returns:
        The match sets, or ``None`` when there is no keyword.

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    needle = (keyword or "").strip().lower()
    if not needle:
        return None
    statuses = {s for s in TASK_STATUSES if _hits(needle, s, status_name(s, locale))}
    for stage in ANNOTATION_STAGES:
        if _hits(needle, stage, stage_name(stage, locale)):
            statuses |= statuses_in_stage(stage)
    if _hits(needle, no_list_yet_name(locale)):
        statuses.add("draft")
    output_types = {k for k in catalog.keys() if _hits(needle, k, catalog.name(k, locale))}
    return KeywordMatch(
        pattern=_contains(needle),
        statuses=frozenset(statuses),
        output_types=frozenset(output_types),
    )
