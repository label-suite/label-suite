"""Unit tests for expanding a list keyword (task-list design 決策 3; clarification D15, D16).

``build_keyword_match`` matches the keyword, column by column, against each status, each
annotation stage (with a draft's "no list yet") and each output type: the internal value
and the display text of the request's language only. Words are never joined across
columns. The task name is matched in SQL through the escaped ``pattern``.
"""

import pytest

from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import KeywordMatch, build_keyword_match


def _match(keyword: str, locale: str) -> KeywordMatch:
    match = build_keyword_match(keyword, locale, OUTPUT_TYPE_CATALOG)
    assert match is not None
    return match


def test_a_status_internal_value_still_matches() -> None:
    """Scenario: 用狀態的內部值搜尋仍會命中 (the matching half)."""
    match = _match("waiting_iaa", "zh-TW")

    assert match.statuses == {"waiting_iaa_confirmation"}
    assert match.output_types == frozenset()


def test_a_stage_internal_value_still_matches() -> None:
    """Scenario: 用標記階段的內部值搜尋仍會命中 (the matching half)."""
    match = _match("official_run", "zh-TW")

    assert match.statuses == {"official_run_in_progress", "completed"}


def test_an_output_type_internal_value_still_matches() -> None:
    """Scenario: 用輸出類型的內部值搜尋仍會命中 (the matching half)."""
    match = _match("entity_recog", "zh-TW")

    assert match.output_types == {"entity_recognition"}
    assert match.statuses == frozenset()


def test_the_chinese_status_text_matches_drafts() -> None:
    assert _match("草稿", "zh-TW").statuses == {"draft"}


def test_no_list_yet_matches_drafts() -> None:
    assert _match("未建立清單", "zh-TW").statuses == {"draft"}
    assert _match("no list", "en").statuses == {"draft"}


def test_the_english_text_matches_in_english() -> None:
    match = _match("Awaiting", "en")

    assert match.statuses == {"waiting_iaa_confirmation"}
    assert match.pattern == "%awaiting%"


def test_the_english_text_does_not_match_in_chinese() -> None:
    """``awaiting`` is in no internal value and in no Chinese text of spec 03-01 Q31."""
    match = _match("Awaiting", "zh-TW")

    assert match.statuses == frozenset()
    assert match.output_types == frozenset()


def test_the_chinese_output_type_name_matches_in_chinese_only() -> None:
    assert _match("實體", "zh-TW").output_types == {"entity_recognition"}
    assert _match("實體", "en").output_types == frozenset()


def test_words_are_not_joined_across_columns() -> None:
    match = _match("情緒分類 單一標籤", "zh-TW")

    assert match.statuses == frozenset()
    assert match.output_types == frozenset()


def test_the_keyword_is_trimmed_and_lower_cased() -> None:
    match = _match("  Draft ", "en")

    assert match.statuses == {"draft"}
    assert match.pattern == "%draft%"


@pytest.mark.parametrize("keyword", ["", "   ", "\t\n", None])
def test_a_blank_keyword_is_no_keyword(keyword: str | None) -> None:
    assert build_keyword_match(keyword, "zh-TW", OUTPUT_TYPE_CATALOG) is None


def test_like_metacharacters_are_escaped_in_the_pattern() -> None:
    assert _match("50%_x\\", "en").pattern == "%50\\%\\_x\\\\%"
