"""Integration tests for ``listUsers`` and ``getUser`` (spec 06-01, task 2.2).

Through the production app on the test database: who may read (401, 403, a demoted
administrator), what each account carries (exactly ten keys, never a credential),
search, the two filters, paging and the sort order, deleted accounts and the request
validation. A platform member stands in for an annotator: annotators hold only task
roles on top of the platform-member system role, so the system-role check refuses them
before any data is read.
"""

from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.support.profile import assert_error, set_user
from tests.support.users import (
    ENDPOINTS,
    MANAGED_USER_KEYS,
    USERS_PATH,
    add_accounts,
    admin,
    endpoint_path,
    member,
    user_path,
)

pytestmark = pytest.mark.integration

FORBIDDEN_TEXT = (
    "hashedPassword",
    "hashed_password",
    "googleSubject",
    "googleEmail",
    "credentialVersion",
    "contactInfo",
    "avatarUrl",
    "anonymizedAt",
    "updatedAt",
    "token",
    "argon2",
)
"""Text that must never appear in a user-management response."""


def _emails(response: httpx.Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [item["email"] for item in response.json()["data"]["items"]]


# --- who may read -------------------------------------------------------------------


async def test_reading_the_list_without_signing_in_is_401(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db, email="ann@example.com")

    response = await client.get(USERS_PATH)

    assert_error(response, 401, "AUTH_REQUIRED")
    assert "ann@example.com" not in response.text


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
async def test_a_platform_member_is_refused_on_every_endpoint_and_sees_no_data(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """[06-01-S05] A platform member reading directly is refused with no account data."""
    browser, _ = await member(client, account_db)
    target = await add_user(account_db, email="ann@example.com", name="Ann Lin")

    response = await browser.request(
        method, endpoint_path(path, target.id), json=body, csrf=method != "GET"
    )

    assert_error(response, 403, "PERMISSION_DENIED")
    for text in ("ann@example.com", "Ann Lin", "answer", "goldLabel", "groundTruth"):
        assert text not in response.text


async def test_a_demoted_administrator_is_refused_with_the_same_credentials(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S06] A demoted administrator is refused at once, with no account data."""
    browser, me = await admin(client, account_db)
    assert (await browser.request("GET", USERS_PATH)).status_code == 200

    await set_user(account_db, me.id, role="user")
    response = await browser.request("GET", USERS_PATH)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert "admin@example.com" not in response.text


# --- what each account carries -------------------------------------------------------


async def test_the_list_holds_every_account_with_exactly_ten_keys(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S09] The list holds every account, inactive ones included."""
    browser, me = await admin(client, account_db)
    inactive = await add_user(
        account_db, email="bob@example.com", name="Bob", is_active=False, google_subject="g-1"
    )
    invitee = await add_user(account_db, email="cy@example.com", name="Cy", plain=None)

    response = await browser.request("GET", USERS_PATH)

    items = {item["email"]: item for item in response.json()["data"]["items"]}
    assert set(items) == {"admin@example.com", "bob@example.com", "cy@example.com"}
    assert all(set(item) == MANAGED_USER_KEYS for item in items.values())
    assert items["bob@example.com"] | {"createdAt": None} == {
        "id": str(inactive.id),
        "name": "Bob",
        "email": "bob@example.com",
        "role": "user",
        "status": "inactive",
        "createdAt": None,
        "isSeeder": False,
        "passwordSetupPending": False,
        "setupMailUnsent": False,
        "deletedCode": None,
    }
    assert items["admin@example.com"]["role"] == "super_admin"
    assert items["admin@example.com"]["id"] == str(me.id)
    assert items["cy@example.com"]["id"] == str(invitee.id)
    assert (
        items["cy@example.com"]["passwordSetupPending"],
        items["cy@example.com"]["setupMailUnsent"],
    ) == (True, True)
    for text in FORBIDDEN_TEXT:
        assert text not in response.text


async def test_one_account_is_read_with_the_same_ten_keys(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)
    target = await add_user(account_db, email="ann@example.com", name="Ann Lin", is_seeder=True)

    response = await browser.request("GET", user_path(target.id))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert set(data) == MANAGED_USER_KEYS
    assert (data["id"], data["email"], data["isSeeder"]) == (
        str(target.id),
        "ann@example.com",
        True,
    )
    assert data["createdAt"].endswith("Z")
    for text in FORBIDDEN_TEXT:
        assert text not in response.text


async def test_a_deleted_account_is_not_listed_and_reads_as_its_code_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)
    gone = await add_user(
        account_db,
        email="gone@example.com",
        is_active=False,
        anonymized=True,
        deleted_code="7KQ2MX",
    )

    listed = await browser.request("GET", USERS_PATH)
    single = await browser.request("GET", user_path(gone.id))

    assert _emails(listed) == ["admin@example.com"]
    assert listed.json()["data"]["total"] == 1
    assert single.status_code == 200, single.text
    data = single.json()["data"]
    assert set(data) == MANAGED_USER_KEYS
    assert (data["status"], data["name"], data["email"], data["deletedCode"]) == (
        "deleted",
        None,
        None,
        "7KQ2MX",
    )
    assert "gone@example.com" not in single.text


# --- search and filters --------------------------------------------------------------


@pytest.mark.parametrize(
    ("keyword", "expected"),
    [
        ("lin", ["chen@example.com", "ann.lin@example.com"]),
        ("LIN", ["chen@example.com", "ann.lin@example.com"]),
        ("  Lin  ", ["chen@example.com", "ann.lin@example.com"]),
        ("小明", ["wang@example.com"]),
        ("ANN.LIN@EXAMPLE", ["ann.lin@example.com"]),
    ],
)
async def test_the_keyword_matches_part_of_the_name_or_the_email_ignoring_case(
    client: httpx.AsyncClient, account_db: AsyncSession, keyword: str, expected: list[str]
) -> None:
    """[06-01-S10] The keyword matches part of the name or the Email, ignoring case."""
    browser, _ = await admin(client, account_db, name="Root")
    await add_user(account_db, email="ann.lin@example.com", name="Ann")
    await add_user(account_db, email="chen@example.com", name="Mei LIN Chen")
    await add_user(account_db, email="wang@example.com", name="王小明")

    response = await browser.request("GET", USERS_PATH, params={"q": keyword})

    assert _emails(response) == expected


async def test_no_match_is_an_empty_page_not_an_error(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S11] No matching account is an empty 200 page."""
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"q": "nobody-here"})

    assert response.status_code == 200
    assert response.json()["data"] == {
        "items": [],
        "total": 0,
        "limit": 20,
        "offset": 0,
        "hasMore": False,
        "totalPages": 0,
        "nextOffset": None,
    }


@pytest.mark.parametrize("keyword", ["%", "_", "\\", "a%b"])
async def test_wildcards_in_the_keyword_are_plain_characters(
    client: httpx.AsyncClient, account_db: AsyncSession, keyword: str
) -> None:
    browser, _ = await admin(client, account_db, name="Root Admin")
    await add_user(account_db, email="ab@example.com", name="a_b")
    await add_user(account_db, email="axb@example.com", name="axb")

    response = await browser.request("GET", USERS_PATH, params={"q": keyword})

    expected = ["ab@example.com"] if keyword == "_" else []
    assert _emails(response) == expected
    assert response.json()["data"]["total"] == len(expected)


async def test_the_role_filter_keeps_only_system_administrators(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S12] The role filter keeps only system administrators."""
    browser, _ = await admin(client, account_db)
    await add_user(account_db, email="boss@example.com", role="super_admin", is_active=False)
    await add_user(account_db, email="ann@example.com")

    admins = await browser.request("GET", USERS_PATH, params={"role": "super_admin"})
    members = await browser.request("GET", USERS_PATH, params={"role": "user"})

    assert sorted(_emails(admins)) == ["admin@example.com", "boss@example.com"]
    assert _emails(members) == ["ann@example.com"]


async def test_the_status_filter_keeps_only_inactive_accounts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S13] The status filter keeps only inactive accounts."""
    browser, _ = await admin(client, account_db)
    await add_user(account_db, email="off@example.com", is_active=False)
    await add_user(account_db, email="on@example.com")

    inactive = await browser.request("GET", USERS_PATH, params={"status": "inactive"})
    active = await browser.request("GET", USERS_PATH, params={"status": "active"})

    assert _emails(inactive) == ["off@example.com"]
    assert sorted(_emails(active)) == ["admin@example.com", "on@example.com"]


# --- paging and order ----------------------------------------------------------------


async def test_the_second_page_starts_at_the_21st_match_with_the_filters_kept(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S14] Page 2 starts at the 21st match and keeps the keyword and filters."""
    browser, _ = await admin(client, account_db, name="Root")
    matches = await add_accounts(account_db, 24, prefix="lin")
    await add_accounts(account_db, 3, prefix="off", is_active=False)
    await add_accounts(account_db, 2, prefix="x", name="Other")
    params = {"q": "lin", "status": "active", "role": "user", "limit": 20}

    page = await browser.request("GET", USERS_PATH, params={**params, "offset": 20})

    data = page.json()["data"]
    assert _emails(page) == [user.email for user in reversed(matches)][20:]
    assert (data["total"], data["limit"], data["offset"]) == (24, 20, 20)
    assert (data["hasMore"], data["totalPages"], data["nextOffset"]) == (False, 2, None)


async def test_fifty_per_page_shows_up_to_fifty_with_the_filters_kept(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S15] Fifty per page shows up to fifty and keeps the keyword and filters."""
    browser, _ = await admin(client, account_db, name="Root")
    matches = await add_accounts(account_db, 52, prefix="lin")
    await add_accounts(account_db, 2, prefix="x", name="Other")

    first = await browser.request("GET", USERS_PATH, params={"q": "lin", "limit": 50})

    data = first.json()["data"]
    assert _emails(first) == [user.email for user in reversed(matches)][:50]
    assert (data["total"], data["totalPages"], data["hasMore"], data["nextOffset"]) == (
        52,
        2,
        True,
        50,
    )


async def test_the_newest_account_comes_first_and_equal_times_break_on_the_id(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S16] The newest account comes first; paging neither repeats nor skips."""
    browser, me = await admin(client, account_db)
    await set_user(account_db, me.id, created_at=datetime(2026, 1, 1, tzinfo=UTC))
    users = await add_accounts(account_db, 3, prefix="u")
    twins = [await add_user(account_db, email=f"twin{n}@example.com") for n in range(2)]
    same = datetime(2026, 12, 1, tzinfo=UTC)
    for twin in twins:
        await set_user(account_db, twin.id, created_at=same)

    pages = [
        await browser.request("GET", USERS_PATH, params={"limit": 2, "offset": offset})
        for offset in (0, 2, 4)
    ]

    twin_order = [t.email for t in sorted(twins, key=lambda t: t.id.hex, reverse=True)]
    expected = twin_order + [u.email for u in reversed(users)] + ["admin@example.com"]
    assert [email for page in pages for email in _emails(page)] == expected


# --- request validation --------------------------------------------------------------


@pytest.mark.parametrize(
    "params",
    [
        {"role": "annotator"},
        {"limit": 0},
        {"limit": 101},
        {"offset": -1},
        {"limit": "ten"},
        {"q": "x" * 255},
    ],
)
async def test_a_query_out_of_range_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession, params: dict[str, object]
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params=params)

    assert_error(response, 422, "VALIDATION_FAILED")


async def test_a_keyword_of_254_characters_after_trimming_is_accepted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"q": f"  {'x' * 254}  "})

    assert response.status_code == 200, response.text


async def test_an_unknown_query_parameter_is_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"colour": "name"})

    assert _emails(response) == ["admin@example.com"]


async def test_a_user_id_that_is_not_a_uuid_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", user_path("not-a-uuid"))

    assert_error(response, 422, "VALIDATION_FAILED")
