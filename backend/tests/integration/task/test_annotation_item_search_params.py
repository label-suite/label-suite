"""The parameters of a search of an annotator's list (spec annotation-list-search 「搜尋字串最多 200
個字」; spec annotation-list-access 「請求的形狀不對時不猜」)."""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.listed_task import Listed, add_listed_task
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

TEXT = {"text": "input"}
ZONE = "Asia/Taipei"


async def test_the_blanks_go_before_the_length_is_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 平台先去空白再算長度."""
    records = [{"text": "字" * 200}, {"text": "\U0001f600" * 200}]
    mine = await add_listed_task(client, account_db, records, TEXT)

    assert await mine.found("   " + "字" * 200 + "   ") == [0]
    assert await mine.found("\U0001f600" * 200) == [1]
    too_long = await mine.ask(search="CANARY" + "x" * 195, timeZone=ZONE)
    [error] = assert_status(too_long, 422, "VALIDATION_FAILED")["errors"]
    assert (error["location"], error["field"]) == ("query", "search")
    assert "CANARY" not in too_long.text
    assert await mine.page(search="  \t ") == await mine.page()


@pytest.mark.parametrize(
    ("more", "field"),
    [
        ({"search": "x"}, "timeZone"),
        ({"search": "x", "timeZone": "Mars/CANARY"}, "timeZone"),
        ({"search": "x", "timeZone": "../CANARY"}, "timeZone"),
        ({"search": "x", "timeZone": "C" * 5_000}, "timeZone"),
        ({"search": "x", "timeZone": ""}, "timeZone"),
    ],
)
async def test_a_search_needs_a_time_zone(
    client: httpx.AsyncClient, account_db: AsyncSession, more: dict[str, str], field: str
) -> None:
    """Scenario: 搜尋的參數不對."""
    mine = await add_listed_task(client, account_db, [{"text": "x"}], TEXT)

    response = await mine.ask(**more)

    [error] = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert (error["location"], error["field"]) == ("query", field)
    assert "CANARY" not in response.text


async def test_a_time_zone_has_at_most_64_characters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await add_listed_task(client, account_db, [{"text": "x"}], TEXT)

    codes = {}
    for length in (64, 65):
        response = await mine.ask(search="x", timeZone="C" * length)
        [error] = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
        assert (error["location"], error["field"]) == ("query", "timeZone")
        codes[length] = error["code"]

    assert codes == {64: "value_error", 65: "string_too_long"}
    assert (await mine.page(timeZone="C" * 65))["total"] == 1


async def test_a_time_zone_alone_is_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 搜尋的參數不對, the last one; and a reviewer's search is an empty page."""
    mine = await add_listed_task(client, account_db, [{"text": "x"}], TEXT)
    both = await sign_in(client, account_db, "both@example.com", Role(mine.task.id, "reviewer"))
    reviewer = Listed(mine.task, both, uuid.uuid4())

    assert (await mine.page(timeZone="Mars/Base"))["total"] == 1
    empty = await reviewer.page(role="reviewer", search="x", timeZone=ZONE)
    assert (empty["items"], empty["total"]) == ([], 0)
    assert (await reviewer.ask(role="reviewer", search="x")).status_code == 422
