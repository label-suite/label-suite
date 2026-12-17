"""Integration tests for the account module's member account reads (task-members-settings
system-design §跨模組取用).

The task module adds members by searching accounts, names its members and finds an
invited person's account by Email through three public functions, never by reading
``users`` itself. A search matches part of the name or the Email in any letter case,
treats ``%`` and ``_`` as plain characters, finds only active accounts that are not
deleted, leaves out the given accounts and returns at most ``limit``. A deleted account is
named by its deletion code only.
"""

import uuid

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.modules.account.models import User
from app.modules.account.service import MemberAccount
from tests.factories.accounts import add_user

pytestmark = pytest.mark.integration


async def _search(
    db: AsyncSession,
    keyword: str,
    *,
    exclude: set[uuid.UUID] | None = None,
    limit: int = 20,
) -> list[MemberAccount]:
    return await account_service.search_member_accounts(
        db, keyword, exclude_ids=exclude or set(), limit=limit
    )


async def test_a_search_matches_part_of_the_name_in_any_case(account_db: AsyncSession) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann Lin")
    await add_user(account_db, email="bob@example.com", name="Bob Wu")

    found = await _search(account_db, "aNN l")

    assert found == [
        MemberAccount(
            id=ann.id, name="Ann Lin", email="ann@example.com", is_active=True, deleted_code=None
        )
    ]


async def test_a_search_matches_part_of_the_email_in_any_case(account_db: AsyncSession) -> None:
    ann = await add_user(account_db, email="ann.lin@example.com", name="安")
    await add_user(account_db, email="bob@example.org", name="鮑")

    found = await _search(account_db, "LIN@EXAMPLE.C")

    assert [account.id for account in found] == [ann.id]


async def test_percent_and_underscore_are_plain_characters(account_db: AsyncSession) -> None:
    literal = await add_user(account_db, email="a_b@example.com", name="50% off")
    await add_user(account_db, email="axb@example.com", name="500 off")

    assert [a.id for a in await _search(account_db, "a_b")] == [literal.id]
    assert [a.id for a in await _search(account_db, "0%")] == [literal.id]


async def test_disabled_and_deleted_accounts_are_not_found(account_db: AsyncSession) -> None:
    active = await add_user(account_db, email="member-active@example.com", name="Member A")
    await add_user(account_db, email="member-off@example.com", name="Member B", is_active=False)
    await add_user(
        account_db,
        email="member-gone@example.com",
        name="Member C",
        is_active=True,
        anonymized=True,
    )

    assert [a.id for a in await _search(account_db, "member")] == [active.id]


async def test_excluded_accounts_are_left_out(account_db: AsyncSession) -> None:
    first = await add_user(account_db, email="m1@example.com", name="Member 1")
    second = await add_user(account_db, email="m2@example.com", name="Member 2")

    found = await _search(account_db, "member", exclude={first.id})

    assert [a.id for a in found] == [second.id]


async def test_at_most_limit_accounts_are_returned_by_name(account_db: AsyncSession) -> None:
    users = [
        await add_user(account_db, email=f"m{i}@example.com", name=f"Member {i}") for i in (3, 1, 2)
    ]
    by_name = sorted(users, key=lambda user: user.name)

    found = await _search(account_db, "member", limit=2)

    assert [a.id for a in found] == [user.id for user in by_name[:2]]


async def test_a_blank_keyword_finds_no_one(account_db: AsyncSession) -> None:
    await add_user(account_db, email="m@example.com", name="Member")

    assert await _search(account_db, "   ") == []


async def test_a_limit_below_one_is_a_programming_error(account_db: AsyncSession) -> None:
    with pytest.raises(ValueError, match="limit"):
        await _search(account_db, "member", limit=0)


async def test_members_are_named_and_a_deleted_one_only_by_its_code(
    account_db: AsyncSession,
) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    off = await add_user(account_db, email="off@example.com", name="Off", is_active=False)
    gone = await add_user(
        account_db, email="gone@example.com", name="Gone", anonymized=True, deleted_code="7KQ2MX"
    )
    missing = uuid.uuid4()

    accounts = await account_service.member_accounts(account_db, {ann.id, off.id, gone.id, missing})

    assert accounts == {
        ann.id: MemberAccount(
            id=ann.id, name="Ann", email="ann@example.com", is_active=True, deleted_code=None
        ),
        off.id: MemberAccount(
            id=off.id, name="Off", email="off@example.com", is_active=False, deleted_code=None
        ),
        gone.id: MemberAccount(
            id=gone.id, name=None, email=None, is_active=False, deleted_code="7KQ2MX"
        ),
    }


async def test_no_members_give_an_empty_mapping(account_db: AsyncSession) -> None:
    assert dict(await account_service.member_accounts(account_db, set())) == {}


async def test_an_account_is_found_by_its_normalized_email(account_db: AsyncSession) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann")

    found = await account_service.member_account_by_email(account_db, "ann@example.com")

    assert found == MemberAccount(
        id=ann.id, name="Ann", email="ann@example.com", is_active=True, deleted_code=None
    )
    assert await account_service.member_account_by_email(account_db, "nobody@example.com") is None


async def test_a_deleted_account_without_a_deletion_code_is_corrupt(
    account_db: AsyncSession,
) -> None:
    gone = await add_user(account_db, email="gone@example.com", is_active=False, anonymized=True)
    await account_db.execute(update(User).where(User.id == gone.id).values(anonymized_code=None))
    await account_db.commit()

    with pytest.raises(ValueError, match="deletion code"):
        await account_service.member_accounts(account_db, {gone.id})


async def test_more_than_100_members_is_a_programming_error(account_db: AsyncSession) -> None:
    with pytest.raises(ValueError, match="100"):
        await account_service.member_accounts(account_db, {uuid.uuid4() for _ in range(101)})


async def test_a_deleted_account_is_never_found_by_email(account_db: AsyncSession) -> None:
    await add_user(account_db, email="gone@example.com", anonymized=True)
    off = await add_user(account_db, email="off@example.com", name="Off", is_active=False)

    assert await account_service.member_account_by_email(account_db, "gone@example.com") is None
    found = await account_service.member_account_by_email(account_db, "off@example.com")
    assert found is not None
    assert (found.id, found.is_active) == (off.id, False)
