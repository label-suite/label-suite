"""The helper that keeps a search for a short number from failing by chance."""

import uuid
from datetime import UTC, datetime

import pytest

from tests.support.random_text import without_random

NUMBER = "7341"
TRACE = uuid.UUID("73417341-7341-4341-8341-734173417341")
WHEN = datetime(2026, 12, 24, 7, 34, 1, 500_000, tzinfo=UTC)


@pytest.mark.parametrize(
    "random",
    [str(TRACE), TRACE.hex, str(TRACE).upper(), WHEN.isoformat(), "2026-12-24T07:34:01.500Z"],
)
def test_a_random_part_is_taken_out(random: str) -> None:
    text = without_random(f'{{"traceId": "{random}", "code": "NOT_FOUND"}}')

    assert text == '{"traceId": "-", "code": "NOT_FOUND"}'


@pytest.mark.parametrize("told", [f'"itemCount": {NUMBER}', "0.7341", "1.5", "2026-12-24"])
def test_a_number_that_was_told_stays(told: str) -> None:
    assert without_random(told) == told
