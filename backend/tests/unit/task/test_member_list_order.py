"""How the member list is ordered (spec task-members "成員清單依看得到的內容排序"; sd §順序).

Which row comes first is written down for every case, and nothing is worked out from the order
under test. The identifiers are swapped in each case: they are random and must decide nothing
between rows that look different.
"""

import random
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.task.schemas import TaskMemberData
from app.modules.task.service.member_list_order import MEMBER_LIST_ORDER
from tests.support.task_members import MEMBER_SORTS

LOW, HIGH = uuid.UUID(int=1), uuid.UUID(int=2)
JOINED = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
ACTIVE = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)


def _load(pending: int, completed: int = 0) -> dict[str, int]:
    return {"assigned": pending + completed, "pending": pending, "completed": completed}


def _member(**changes: Any) -> TaskMemberData:
    values: dict[str, Any] = {
        "kind": "membership",
        "id": LOW,
        "name": "Ann",
        "deleted_code": None,
        "email": "ann@example.com",
        "task_role": "annotator",
        "status": "active",
        "review_load": None,
        "joined_at": JOINED,
        "last_activity_at": None,
        "last_active_leader": False,
    }
    return TaskMemberData(**(values | changes))


INVITED = {"kind": "invitation", "name": None, "status": "invited"}
GONE = {"name": None, "email": None}

ALIKE: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {
    "joined": ({}, {"joined_at": JOINED + timedelta(microseconds=1)}),
    "name": ({"name": "Amy"}, {"name": "Bob"}),
    "name in Chinese": ({"name": "丁語彤"}, {"name": "陳艾美"}),
    "name before email": (
        {"name": "Amy", "email": "z@example.com"},
        {"name": "Bob", "email": "a@example.com"},
    ),
    "an invitation by its email": (
        INVITED | {"email": "amy@example.com"},
        {"name": "Bob", "email": "a@example.com"},
    ),
    "a name before an invitation": (
        {"name": "Amy", "email": "z@example.com"},
        INVITED | {"email": "bob@example.com"},
    ),
    "no name": ({}, {"name": None}),
    "email": ({"email": "a@example.com"}, {"email": "b@example.com"}),
    "email whatever its case": ({"email": "a@example.com"}, {"email": "B@example.com"}),
    "no email": ({}, {"email": None}),
    "role": ({"task_role": "reviewer"}, {"task_role": "annotator"}),
    "active, disabled": ({"status": "active"}, {"status": "disabled"}),
    "disabled, invited": ({"status": "disabled"}, {"status": "invited"}),
    "invited, expired": (
        INVITED | {"status": "invited"},
        INVITED | {"status": "invitation_expired"},
    ),
    "pending": ({"review_load": _load(2, 5)}, {"review_load": _load(3)}),
    "no load": ({"review_load": _load(9)}, {}),
    "assigned": ({"review_load": _load(3, 1)}, {"review_load": _load(3, 2)}),
    "last active": (
        {"last_activity_at": ACTIVE + timedelta(microseconds=1)},
        {"last_activity_at": ACTIVE},
    ),
    "never active": ({"last_activity_at": ACTIVE}, {}),
    "code": (GONE | {"deleted_code": "2AAAAA"}, GONE | {"deleted_code": "3AAAAA"}),
    "letters of the name": ({"name": "Ann"}, {"name": "ann"}),
    "letters of the email": ({"email": "Ann@example.com"}, {"email": "ann@example.com"}),
}
"""What is different, for the row that comes first and for the second one."""

CHOSEN = {
    "joined": {"joined_at"},
    "name": {"name"},
    "name in Chinese": {"name"},
    "name before email": {"name"},
    "an invitation by its email": {"name"},
    "a name before an invitation": {"name"},
    "pending": {"review_load"},
    "last active": {"last_active"},
}
"""The columns that decide by themselves when they are the ones chosen."""


@pytest.mark.parametrize(
    ("different", "sort"),
    [
        (different, sort)
        for different in ALIKE
        for sort in MEMBER_SORTS
        if sort.partition(".")[0] not in CHOSEN.get(different, set())
    ],
)
async def test_what_is_seen_decides_between_rows_alike(different: str, sort: str) -> None:
    """Scenario: 相同時依看得到的內容. Neither the identifiers nor the direction matter.

    A row without a value in the chosen column is among them, so it is last in both directions.
    """
    first, second = ALIKE[different]

    for ids in ((LOW, HIGH), (HIGH, LOW)):
        ahead = _member(**(first | {"id": ids[0]}))
        behind = _member(**(second | {"id": ids[1]}))
        for given in ([ahead, behind], [behind, ahead]):
            assert await MEMBER_LIST_ORDER.sort(given, sort) == [ahead, behind]


@pytest.mark.parametrize("different", CHOSEN)
async def test_the_chosen_column_follows_its_direction(different: str) -> None:
    (column,) = CHOSEN[different]
    rows = [
        _member(**(row | {"id": row_id}))
        for row, row_id in zip(ALIKE[different], (HIGH, LOW), strict=True)
    ]
    small_first = rows[::-1] if different == "last active" else rows

    assert await MEMBER_LIST_ORDER.sort(rows, f"{column}.asc") == small_first
    assert await MEMBER_LIST_ORDER.sort(rows, f"{column}.desc") == small_first[::-1]


@pytest.mark.parametrize("sort", MEMBER_SORTS)
async def test_the_ties_decide_in_their_own_order(sort: str) -> None:
    """Each row loses to the one before it on one thing, and wins on all that come after.

    The rows have the same value in the chosen column, or none.
    """
    late, b = {"last_activity_at": ACTIVE}, {"email": "b@example.com"}
    recent = {"last_activity_at": ACTIVE + timedelta(days=1)}
    ladders: dict[str, list[dict[str, Any]]] = {
        "seen by itself": [
            {"task_role": "reviewer", "status": "invitation_expired"},
            {"status": "active", "deleted_code": "9AAAAA"},
            {"status": "disabled", "deleted_code": "8AAAAA"},
            {"status": "disabled", "deleted_code": "9AAAAA", "email": "ANN@example.com"},
        ],
        "email, role": [
            {"email": "a@example.com"},
            {"email": "b@example.com", "task_role": "reviewer"},
        ],
        "code, letters": [
            {"deleted_code": "2AAAAA", "name": "ann"},
            {"deleted_code": "3AAAAA", "name": "Ann"},
        ],
        "letters": [{"email": "ann@example.com"}, {"name": "ann", "email": "Ann@example.com"}],
    }
    if sort.startswith(("review_load", "last_active")):
        ladders["joined, name"] = [
            {"name": "Bob"},
            {"joined_at": JOINED + timedelta(days=1), "name": "Amy"},
        ]
    if not sort.startswith("joined_at"):
        ladders["joined"] = [b, {"joined_at": JOINED + timedelta(days=1), "email": "a@example.com"}]
    if not sort.startswith("name"):
        ladders["name"] = [b, {"name": "Bob", "email": "a@example.com"}]
    if not sort.startswith("review_load"):
        ladders["load"] = [
            {"status": "active", "review_load": _load(5), **late},
            {"status": "disabled", "review_load": _load(2, 6), **late},
            {"status": "disabled", "review_load": _load(3), **late},
        ]
    if not sort.startswith("last_active"):
        ladders["activity"] = [
            {"review_load": _load(3), **late},
            {"review_load": _load(3, 1), **recent, "deleted_code": "9AAAAA"},
            {"review_load": _load(3, 1), **late, "deleted_code": "8AAAAA"},
        ]

    for ladder in ladders.values():
        rows = [
            _member(**(changes | {"id": uuid.UUID(int=9 - place)}))
            for place, changes in enumerate(ladder)
        ]
        assert await MEMBER_LIST_ORDER.sort(rows[::-1], sort) == rows


async def test_the_two_rows_of_one_person_are_ordered_by_role() -> None:
    """Scenario: 同一個人的兩列各自排; without a load an annotator is last in both directions."""
    for ids in ((LOW, HIGH), (HIGH, LOW)):
        reviewer = _member(id=ids[0], task_role="reviewer", review_load=_load(0))
        annotator = _member(id=ids[1])
        for sort in MEMBER_SORTS:
            ordered = await MEMBER_LIST_ORDER.sort([annotator, reviewer], sort)
            assert ordered == [reviewer, annotator]


LEADER = {"task_role": "project_leader"}


async def test_leaders_stay_on_top_and_follow_the_order_among_themselves() -> None:
    """The leaders are the last by every column, and each differs from the other in all four."""
    yan = _member(
        **LEADER, id=HIGH, name="嚴", joined_at=JOINED + timedelta(days=8), last_activity_at=ACTIVE
    )
    long = _member(
        **LEADER,
        id=uuid.UUID(int=3),
        name="龔",
        joined_at=JOINED + timedelta(days=9),
        last_activity_at=ACTIVE - timedelta(days=1),
    )
    ann = _member(id=LOW, last_activity_at=ACTIVE - timedelta(days=5))

    for sort, leaders in {
        "name.asc": [yan, long],
        "name.desc": [long, yan],
        "joined_at.asc": [yan, long],
        "joined_at.desc": [long, yan],
        "last_active.asc": [long, yan],
        "last_active.desc": [yan, long],
        "review_load.asc": [yan, long],
        "review_load.desc": [yan, long],
    }.items():
        assert await MEMBER_LIST_ORDER.sort([ann, long, yan], sort) == [*leaders, ann]


@pytest.mark.parametrize("sort", MEMBER_SORTS)
async def test_only_rows_that_look_the_same_are_ordered_by_identifier(sort: str) -> None:
    small, large = _member(id=LOW), _member(id=HIGH)

    assert await MEMBER_LIST_ORDER.sort([large, small], sort) == [small, large]


async def test_the_order_given_changes_nothing() -> None:
    looks = [
        {"name": name, "task_role": role, "review_load": load, "last_activity_at": at}
        for name in ("beta", "BETA", "丁", None)
        for role, load in (
            ("project_leader", None),
            ("reviewer", _load(1)),
            ("reviewer", _load(1, 1)),
            ("annotator", None),
        )
        for at in (None, ACTIVE)
    ]
    rows = [_member(**look, id=uuid.UUID(int=number)) for number, look in enumerate(looks)]
    for sort in MEMBER_SORTS:
        expected = await MEMBER_LIST_ORDER.sort(rows, sort)
        for seed in range(20):
            mixed = random.Random(seed).sample(rows, len(rows))  # noqa: S311
            assert await MEMBER_LIST_ORDER.sort(mixed, sort) == expected
