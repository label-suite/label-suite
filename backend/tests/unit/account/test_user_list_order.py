"""The order of the account list, over what the response shows and nothing else (#1372, D1, D3)."""

import random
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, get_args

import pytest

from app.modules.account.schemas import ManagedUserData, UserListSort
from app.modules.account.service.user_list_order import USER_LIST_ORDER

LOW, HIGH = uuid.UUID(int=1), uuid.UUID(int=2)
MADE = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
SORTS = get_args(UserListSort)


def _account(**changes: Any) -> ManagedUserData:
    values: dict[str, Any] = {
        "id": LOW,
        "name": "Ann",
        "email": "ann@example.com",
        "role": "user",
        "status": "active",
        "created_at": MADE,
        "is_seeder": False,
        "password_setup_pending": False,
        "setup_mail_unsent": False,
        "deleted_code": None,
    }
    return ManagedUserData(**(values | changes))


def _deleted(code: str, **changes: Any) -> ManagedUserData:
    gone = {"name": None, "email": None, "status": "deleted", "deleted_code": code}
    return _account(**(gone | changes))


async def _order(rows: list[ManagedUserData], sort: str) -> list[ManagedUserData]:
    return await USER_LIST_ORDER.sort(rows, sort)


FIRST_AND_SECOND = {
    "created at": ({"created_at": MADE + timedelta(microseconds=1)}, {}),
    "name": ({"name": "Amy"}, {"name": "Bob"}),
    "name in Chinese": ({"name": "丁語彤"}, {"name": "陳思妤"}),
    "no name": ({}, {"name": None}),
    "email": ({"email": "a@example.com"}, {"email": "b@example.com"}),
    "no email": ({}, {"email": None}),
    "role": ({"role": "super_admin"}, {"role": "user"}),
    "active before inactive": ({"status": "active"}, {"status": "inactive"}),
    "inactive before deleted": ({"status": "inactive"}, {"status": "deleted"}),
    "can be deactivated": ({"is_seeder": False}, {"is_seeder": True}),
    "no mail to send again": (
        {"password_setup_pending": False},
        {"password_setup_pending": True},
    ),
    "code": ({"deleted_code": "2AAAAA"}, {"deleted_code": "3AAAAA"}),
    "letters of the name": ({"name": "Ann"}, {"name": "ann"}),
}
"""What is different, for the account that comes first and for the second one."""

CHOSEN = {
    "created at": {"created_at"},
    "name": {"name"},
    "name in Chinese": {"name"},
    "email": {"email"},
}
"""The columns that decide by themselves when they are the ones chosen."""


@pytest.mark.parametrize(
    ("different", "sort"),
    [
        (different, sort)
        for different in FIRST_AND_SECOND
        for sort in SORTS
        if sort.partition(".")[0] not in CHOSEN.get(different, set())
    ],
)
async def test_what_is_seen_decides_between_accounts_alike(different: str, sort: str) -> None:
    """Scenario: 排序值相同時依看得到的內容. The identifiers never matter, nor the direction."""
    first, second = FIRST_AND_SECOND[different]

    for ids in ((LOW, HIGH), (HIGH, LOW)):
        ahead = _account(**(first | {"id": ids[0]}))
        behind = _account(**(second | {"id": ids[1]}))
        for given in ([ahead, behind], [behind, ahead]):
            assert await _order(given, sort) == [ahead, behind]


async def test_the_ties_decide_in_their_own_order() -> None:
    """Each account loses to the one before it on one thing, and wins on all that come after."""
    rows = [
        _account(created_at=MADE + timedelta(days=1), name="Z", id=HIGH),
        _account(name="A", email="z@example.com"),
        _account(name="B", email="a@example.com", role="user"),
        _account(name="B", email="b@example.com", role="super_admin", status="inactive"),
        _account(name="B", email="b@example.com", role="user", status="active", is_seeder=True),
        _account(name="B", email="b@example.com", role="user", status="inactive"),
    ]

    assert await _order(rows[::-1], "created_at.desc") == rows


@pytest.mark.parametrize("status", ["inactive", "deleted"])
async def test_only_an_active_account_has_a_mail_to_send_again(status: str) -> None:
    """The button is not there for the others, so their order must not tell that they wait."""
    waiting = _account(status=status, password_setup_pending=True, id=LOW)
    done = _account(status=status, password_setup_pending=False, id=HIGH)

    assert await _order([done, waiting], "name.asc") == [waiting, done]


@pytest.mark.parametrize("sort", ["name.asc", "name.desc", "email.asc", "email.desc"])
async def test_accounts_without_a_name_and_an_email_come_last(sort: str) -> None:
    named = [_account(name="Ann", email="a@example.com", created_at=MADE - timedelta(days=9))]
    gone = [_deleted("3AAAAA", created_at=MADE), _deleted("2AAAAA", created_at=MADE)]

    ordered = await _order([*gone, *named], sort)

    assert ordered == [*named, gone[1], gone[0]]


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name.asc", "Amy bob 丁語彤 林佳蓉 陳思妤"),
        ("name.desc", "陳思妤 林佳蓉 丁語彤 bob Amy"),
        ("email.asc", "陳思妤 林佳蓉 丁語彤 bob Amy"),
        ("email.desc", "Amy bob 丁語彤 林佳蓉 陳思妤"),
        ("created_at.asc", "丁語彤 Amy 陳思妤 bob 林佳蓉"),
        ("created_at.desc", "林佳蓉 bob 陳思妤 Amy 丁語彤"),
    ],
)
async def test_every_column_goes_both_ways(sort: str, expected: str) -> None:
    rows = [
        _account(name=name, email=f"{letter}@example.com", created_at=MADE + timedelta(hours=at))
        for name, letter, at in (
            ("Amy", "e", 2),
            ("bob", "d", 4),
            ("丁語彤", "c", 1),
            ("林佳蓉", "b", 5),
            ("陳思妤", "a", 3),
        )
    ]

    assert " ".join(str(row.name) for row in await _order(rows, sort)) == expected


@pytest.mark.parametrize("sort", SORTS)
async def test_the_order_given_does_not_matter(sort: str) -> None:
    dice = random.Random(1372)  # noqa: S311 - a repeatable shuffle, nothing secret
    rows = [
        _account(
            id=uuid.UUID(int=number),
            name=dice.choice(["Ann", "ann", "丁", "2"]),
            email=dice.choice(["a@example.com", "b@example.com"]),
            role=dice.choice(["user", "super_admin"]),
            status=dice.choice(["active", "inactive"]),
            created_at=MADE + timedelta(days=dice.randrange(3)),
        )
        for number in range(60)
    ] + [_deleted(f"{number}AAAAA", id=uuid.UUID(int=100 + number)) for number in range(2, 9)]
    expected = await _order(rows, sort)

    for _ in range(5):
        dice.shuffle(rows)
        assert await _order(rows, sort) == expected


def test_the_order_offers_exactly_the_listed_choices() -> None:
    assert USER_LIST_ORDER.choices == SORTS
