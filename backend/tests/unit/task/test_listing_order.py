"""How the task list is ordered (spec task-list "排序值相同時依看得到的內容"; sd §順序).

Which row comes first is written down for every case, and nothing is worked out from the order
under test. The identifiers are swapped in each case: they are random and must decide nothing
between rows that look different.
"""

import random
import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.task.repository import TaskRow
from app.modules.task.service.listing_order import TASK_LIST_ORDER

NOW = datetime(2026, 12, 9, 8, 0, tzinfo=UTC)
SMALL, LARGE = uuid.UUID(int=1), uuid.UUID(int=2)
ROW = TaskRow(
    id=SMALL, name="情緒", status="draft", outputs=("single_label",), updated_at=NOW, leads=False
)
BY_NAME = ("task_name.asc", "task_name.desc")
BY_UPDATE = ("updated_at.asc", "updated_at.desc")

ALIKE = {
    "the newer one": (BY_NAME, {"updated_at": NOW + timedelta(milliseconds=1)}, {}),
    "the smaller name": (BY_UPDATE, {"name": "丁"}, {"name": "陳"}),
    "digits before letters": (BY_UPDATE, {"name": "2026"}, {"name": "Alpha"}),
    "letters whatever their case": (BY_UPDATE, {"name": "alpha"}, {"name": "BETA"}),
    "the name before the output types": (
        BY_UPDATE,
        {"name": "alpha", "outputs": ("single_label",)},
        {"name": "BETA", "outputs": ("multi_label",)},
    ),
    "the output types": (
        BY_NAME + BY_UPDATE,
        {"outputs": ("multi_label",)},
        {"outputs": ("single_label",)},
    ),
    "their order in the task": (
        BY_NAME + BY_UPDATE,
        {"outputs": ("multi_label", "single_label")},
        {"outputs": ("single_label", "multi_label")},
    ),
    "types that are on no list": (
        BY_NAME + BY_UPDATE,
        {"outputs": ("gone_a",)},
        {"outputs": ("gone_b",)},
    ),
    "the dry run before the official run": (
        BY_NAME + BY_UPDATE,
        {"status": "waiting_iaa_confirmation"},
        {"status": "official_run_in_progress"},
    ),
    "a draft after every stage": (
        BY_NAME + BY_UPDATE,
        {"status": "completed"},
        {"status": "draft", "leads": True},
    ),
    "the status within the dry run": (
        BY_NAME + BY_UPDATE,
        {"status": "dry_run_in_progress"},
        {"status": "waiting_iaa_confirmation"},
    ),
    "the status within the official run": (
        BY_NAME + BY_UPDATE,
        {"status": "official_run_in_progress"},
        {"status": "completed"},
    ),
    "a draft that can be deleted": (BY_NAME + BY_UPDATE, {"leads": True}, {}),
    "the letter case of the name": (BY_NAME + BY_UPDATE, {"name": "BETA"}, {"name": "beta"}),
    "deleting before the letter case": (
        BY_NAME + BY_UPDATE,
        {"name": "beta", "leads": True},
        {"name": "BETA"},
    ),
    "the letter case when only one is led, but no draft": (
        BY_NAME + BY_UPDATE,
        {"name": "BETA", "status": "completed"},
        {"name": "beta", "status": "completed", "leads": True},
    ),
}
"""What differs, the orders it is tried in, and the rows: the first one is always in front."""


@pytest.mark.parametrize(
    ("sort", "first", "second"),
    [
        pytest.param(sort, first, second, id=f"{case}, {sort}")
        for case, (sorts, first, second) in ALIKE.items()
        for sort in sorts
    ],
)
async def test_rows_alike_are_ordered_by_what_is_seen(
    sort: str, first: dict[str, Any], second: dict[str, Any]
) -> None:
    for one, other in ((SMALL, LARGE), (LARGE, SMALL)):
        ahead, behind = replace(ROW, id=one, **first), replace(ROW, id=other, **second)

        assert await TASK_LIST_ORDER.sort([behind, ahead], sort) == [ahead, behind]
        assert await TASK_LIST_ORDER.sort([ahead, behind], sort) == [ahead, behind]


@pytest.mark.parametrize("sort", BY_NAME + BY_UPDATE)
async def test_only_rows_that_look_the_same_are_ordered_by_identifier(sort: str) -> None:
    small, large = replace(ROW, id=SMALL), replace(ROW, id=LARGE)

    assert await TASK_LIST_ORDER.sort([large, small], sort) == [small, large]


async def test_the_chosen_column_comes_first_in_the_chosen_direction() -> None:
    old = replace(ROW, name="陳", updated_at=NOW - timedelta(days=1))
    new = replace(ROW, id=LARGE, name="丁")

    ordered = [await TASK_LIST_ORDER.sort([old, new], sort) for sort in BY_NAME + BY_UPDATE]

    assert ordered == [[new, old], [old, new], [old, new], [new, old]]


async def test_the_order_given_changes_nothing() -> None:
    rows = [
        replace(ROW, id=uuid.UUID(int=number), name=name, status=status, leads=leads)
        for number, (name, status, leads) in enumerate(
            (name, status, leads)
            for name in ("beta", "BETA", "丁")
            for status in ("draft", "completed")
            for leads in (True, False)
        )
    ]
    for sort in BY_NAME + BY_UPDATE:
        expected = await TASK_LIST_ORDER.sort(rows, sort)
        for seed in range(20):
            mixed = random.Random(seed).sample(rows, len(rows))  # noqa: S311
            assert await TASK_LIST_ORDER.sort(mixed, sort) == expected
