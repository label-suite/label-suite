"""Search and filters of ``GET /api/v1/tasks`` (spec task-list "關鍵字逐欄比對名稱與三種分類欄位",
"三個篩選器依任務設定篩選"; design 決策 3, 4; clarification D15, D16).

The keyword is matched column by column: the stored name, and each status, annotation stage
and output type by its internal value or its display text in the ``Accept-Language``
language. Names are compared through ``lower()``; SQLite's ``lower()`` only folds ASCII
letters, so a non-ASCII upper-case letter would not match its lower case there (a known
difference, system-design T4); these tests use Chinese and ASCII only. Output types are
matched as ``"key"`` in the stored subtree, the same SQL on both databases (sd T2). Every
test runs on SQLite and on PostgreSQL.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_cell
from tests.support.task_list import add_creator, item, item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration


async def _admin(client: httpx.AsyncClient, db: AsyncSession) -> Browser:
    return await sign_in(client, db, "admin@example.com", system_role="super_admin")


async def _tasks(
    db: AsyncSession, *specs: tuple[str, TaskStatus, Sequence[str]]
) -> list[uuid.UUID]:
    creator = await add_creator(db)
    return [
        (await add_task(db, created_by=creator, name=name, status=status, outputs=outputs)).id
        for name, status, outputs in specs
    ]


async def _found(browser: Browser, locale: str, **params: str | int) -> set[uuid.UUID]:
    return set(item_ids(await list_tasks(browser, locale=locale, **params)))


async def test_a_keyword_matches_part_of_the_name_ignoring_case(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S08] (API half) 「情緒」 finds one name and ``SENTIMENT`` the other."""
    t1, t2, _ = await _tasks(
        account_db,
        ("情緒分類 2026 秋", "draft", ["single_label"]),
        ("Sentiment Round 3", "draft", ["single_label"]),
        ("Other", "draft", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="情緒") == {t1}
    assert await _found(admin, "zh-TW", keyword="SENTIMENT") == {t2}


async def test_the_chinese_status_text_finds_drafts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S09] (API half) 「草稿」 finds the two drafts and not the completed task."""
    t1, t2, _ = await _tasks(
        account_db,
        ("One", "draft", ["single_label"]),
        ("Two", "draft", ["single_label"]),
        ("Three", "completed", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="草稿") == {t1, t2}


async def test_the_english_status_text_finds_in_english(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S10] (API half) ``Awaiting`` with ``Accept-Language: en`` finds only T1."""
    t1, _, _ = await _tasks(
        account_db,
        ("One", "waiting_iaa_confirmation", ["single_label"]),
        ("Two", "draft", ["single_label"]),
        ("Three", "official_run_in_progress", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "en", keyword="Awaiting") == {t1}


async def test_the_search_only_matches_the_current_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S48] ``Awaiting`` with ``Accept-Language: zh-TW`` finds nothing."""
    await _tasks(account_db, ("One", "waiting_iaa_confirmation", ["single_label"]))
    admin = await _admin(client, account_db)

    response = await list_tasks(admin, locale="zh-TW", keyword="Awaiting")

    assert item_ids(response) == []
    assert response.json()["data"]["total"] == 0


async def test_the_search_does_not_match_the_update_date(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S49] A date the task was updated on does not find it."""
    creator = await add_creator(account_db)
    await add_task(
        account_db,
        created_by=creator,
        name="Dated",
        updated_at=datetime(2026, 12, 9, 8, 0, tzinfo=UTC),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="2026-12-09") == set()


async def test_words_are_not_joined_across_columns(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S72] 「情緒分類 單一標籤」 does not find a task named 「情緒分類」 with 單一標籤."""
    await _tasks(account_db, ("情緒分類", "draft", ["single_label"]))
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="情緒分類 單一標籤") == set()


async def test_no_list_yet_finds_draft_tasks(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用未建立清單搜得到草稿任務."""
    t1, _ = await _tasks(
        account_db,
        ("One", "draft", ["single_label"]),
        ("Two", "dry_run_in_progress", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="未建立清單") == {t1}


async def test_a_status_internal_value_still_finds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用狀態的內部值搜尋仍會命中 (API half)."""
    t1, _ = await _tasks(
        account_db,
        ("One", "waiting_iaa_confirmation", ["single_label"]),
        ("Two", "dry_run_in_progress", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="waiting_iaa") == {t1}


async def test_a_stage_internal_value_still_finds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用標記階段的內部值搜尋仍會命中 (API half)."""
    t1, _ = await _tasks(
        account_db,
        ("One", "completed", ["single_label"]),
        ("Two", "dry_run_in_progress", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="official_run") == {t1}


async def test_an_output_type_internal_value_still_finds(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用輸出類型的內部值搜尋仍會命中 (API half)."""
    t1, _ = await _tasks(
        account_db,
        ("One", "draft", ["entity_recognition"]),
        ("Two", "draft", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "zh-TW", keyword="entity_recog") == {t1}


async def test_like_metacharacters_in_the_keyword_are_plain(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    t1, _ = await _tasks(
        account_db,
        ("50% off", "draft", ["single_label"]),
        ("500 off", "draft", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    assert await _found(admin, "en", keyword="50%") == {t1}


async def test_one_output_type_finds_every_task_that_has_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S12] (API half) ``entity_recognition`` finds T1, which keeps its three types."""
    t1, _ = await _tasks(
        account_db,
        ("One", "draft", ["single_label", "entity_recognition", "free_text"]),
        ("Two", "draft", ["multi_label"]),
    )
    admin = await _admin(client, account_db)

    response = await list_tasks(admin, outputType="entity_recognition")

    assert item_ids(response) == [t1]
    assert item(response, t1)["outputTypes"] == ["single_label", "entity_recognition", "free_text"]


async def test_a_compound_task_is_in_every_one_of_its_filters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S13] (API half) T1 is listed once under each of its types; T2 under none."""
    t1, t2 = await _tasks(
        account_db,
        ("One", "draft", ["single_label", "entity_recognition", "free_text"]),
        ("Two", "draft", ["multi_label"]),
    )
    admin = await _admin(client, account_db)

    for key in ("single_label", "entity_recognition", "free_text"):
        assert item_ids(await list_tasks(admin, outputType=key)) == [t1]
    assert item_ids(await list_tasks(admin, outputType="multi_label")) == [t2]


async def test_stage_and_status_together_take_the_intersection(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記階段與狀態同時篩選取交集 (API half)."""
    t1, _, _ = await _tasks(
        account_db,
        ("One", "dry_run_in_progress", ["single_label"]),
        ("Two", "official_run_in_progress", ["single_label"]),
        ("Three", "draft", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    response = await list_tasks(admin, annotationStage="dry_run", status="official_run_in_progress")
    assert item_ids(response) == []
    assert response.json()["data"]["total"] == 0
    both = await list_tasks(admin, annotationStage="dry_run", status="dry_run_in_progress")
    assert item_ids(both) == [t1]


@pytest.mark.parametrize(
    ("field", "value"),
    [("outputType", "sentiment"), ("annotationStage", "no_list_yet"), ("status", "archived")],
)
async def test_values_outside_the_lists_are_rejected(
    client: httpx.AsyncClient, account_db: AsyncSession, field: str, value: str
) -> None:
    """Scenario: API 拒絕不在名單的篩選值."""
    member = await sign_in(client, account_db, "a@example.com")

    body = assert_error(await list_tasks(member, **{field: value}), 422, "VALIDATION_FAILED")

    assert [(e["location"], e["field"]) for e in body["errors"]] == [("query", field)]


async def test_an_unknown_output_type_is_forbidden_while_the_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", "task.list.view", False)

    assert_error(await list_tasks(member, outputType="sentiment"), 403, "PERMISSION_DENIED")


async def test_a_keyword_longer_than_200_characters_is_rejected(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 關鍵字太長時被拒絕 (API half)."""
    member = await sign_in(client, account_db, "a@example.com")

    body = assert_error(await list_tasks(member, keyword=" " + "a" * 201), 422, "VALIDATION_FAILED")

    assert [(e["location"], e["field"]) for e in body["errors"]] == [("query", "keyword")]
    assert (await list_tasks(member, keyword=f"  {'a' * 200}  ")).status_code == 200


@pytest.mark.parametrize("sort", ["status.asc", "task_name", "TASK_NAME.ASC", ""])
async def test_an_order_outside_the_list_is_rejected(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    """Scenario: 名單以外的排序被拒絕."""
    member = await sign_in(client, account_db, "a@example.com")

    body = assert_error(await list_tasks(member, sort=sort), 422, "VALIDATION_FAILED")

    assert [(e["location"], e["field"], e["code"]) for e in body["errors"]] == [
        ("query", "sort", "literal_error")
    ]


async def test_the_four_orders_are_taken_and_the_newest_update_is_the_default(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await _tasks(
        account_db,
        ("One", "draft", ["single_label"]),
        ("Two", "draft", ["single_label"]),
        ("Three", "completed", ["single_label"]),
    )
    admin = await _admin(client, account_db)

    for sort in ("task_name.asc", "task_name.desc", "updated_at.asc", "updated_at.desc"):
        assert len(item_ids(await list_tasks(admin, sort=sort))) == 3
    by_default = item_ids(await list_tasks(admin))
    assert by_default == item_ids(await list_tasks(admin, sort="updated_at.desc"))
