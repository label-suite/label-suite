"""Every operation of the API has a way to be called by the leak scan (05-03-S54)."""

import pytest

from tests.support.leak_calls import CALLS, operations, unregistered
from tests.support.leak_scene import DOCUMENT


def test_every_operation_has_a_way_to_call_it() -> None:
    """Scenario: 新增的端點自動受檢."""
    assert unregistered(DOCUMENT, CALLS) == [], "register it in tests/support/leak_calls.py"
    assert set(CALLS) == {operation.id for operation in operations(DOCUMENT)}


@pytest.mark.parametrize("operation_id", sorted(CALLS))
def test_an_operation_without_one_is_named(operation_id: str) -> None:
    kept = {name: build for name, build in CALLS.items() if name != operation_id}

    assert unregistered(DOCUMENT, kept) == [operation_id]
