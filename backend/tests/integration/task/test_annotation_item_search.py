"""Searching the items of an annotator's own list (spec annotation-list-search; spec 04-01
§篩選與搜尋).

Everything is imported and published for real, so what is searched is what publishing prepared.
Every expected result is written down, and both databases have to give it. That nothing can be
found out about what may not be searched is in ``test_annotation_item_isolation.py``.
"""

import logging
import subprocess
import sys
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskItemSearchText,
)
from tests.support.annotation_list import member_of
from tests.support.history import submit_slot
from tests.support.listed_task import CALLER, Listed, add_listed_task
from tests.support.publications import add_ready_task, end_round, official, published
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

TEXT = {"text": "input"}
ID_TEXT = ["id", "text"]
THREAD: dict[str, str | None] = {
    "column": "talk",
    "text": "say",
    "speaker": "who",
    "turn_id": None,
    "reply_to": None,
}
ZONE = "Asia/Taipei"


async def _submit(
    db: AsyncSession, mine: Listed, record: int, at: datetime, status: str = "submitted"
) -> None:
    """Let the caller submit, or save, one record at a time."""
    slot = await db.scalar(
        select(TaskAnnotationAssignment.id).where(
            TaskAnnotationAssignment.dataset_item_id == mine.task.items[record],
            TaskAnnotationAssignment.assignee_membership_id == mine.member,
        )
    )
    assert slot is not None
    await submit_slot(db, slot, status=status)
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == slot)
        .values(saved_at=at, submitted_at=at if status == "submitted" else None)
    )
    await db.commit()


# --- 比對哪些內容 ---------------------------------------------------------------------


async def test_every_input_is_searched_on_every_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S68] Scenario: 搜尋比對輸入欄位."""
    records = [{"title": f"標題 {n}", "text": f"內文 {n}"} for n in range(11)]
    records[4]["text"] = "談到台積電的那一篇"
    roles = {"title": "input", "text": "input"}
    mine = await add_listed_task(client, account_db, records, roles)

    page = await mine.page(search="台積電", timeZone=ZONE, limit=2)

    assert page["total"] == 1
    [row] = page["items"]
    assert row["datasetItemId"] == str(mine.task.items[4])
    assert row["summary"] == "標題 4"


async def test_an_output_is_not_searched(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S69] Scenario: 搜尋不比對輸出欄位."""
    records = [{"text": f"text {n}", "gold": "台積電"} for n in range(3)]
    mine = await add_listed_task(
        client, account_db, records, {"text": "input", "gold": "output"}, list_title="gold"
    )

    assert await mine.found("台積電") == []
    assert await mine.found("text 1") == [1]


@pytest.mark.parametrize(
    ("title", "found"), [(None, []), ("other", []), ("source", [1])], ids=["none", "other", "it"]
)
async def test_a_reference_is_searched_only_as_the_title(
    client: httpx.AsyncClient, account_db: AsyncSession, title: str | None, found: list[int]
) -> None:
    """[04-01-S70] Scenario: 搜尋不比對背景欄位."""
    records = [
        {"text": f"text {n}", "source": "日報" if n == 1 else "x", "other": "y"} for n in range(3)
    ]
    roles = {"text": "input", "source": "evidence", "other": "evidence"}
    mine = await add_listed_task(client, account_db, records, roles, list_title=title)

    assert await mine.found("日報") == found


async def test_who_speaks_and_what_they_say_are_one_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S71] Scenario: 用發言者名稱搜得到: the third turn of one whose first is blank."""
    talk = [{"who": "A", "say": " "}, {"who": "B", "say": "早"}, {"who": "王小明", "say": "你好"}]
    records = [{"talk": talk, "note": "備註"}, {"talk": [{"who": "C", "say": "安"}], "note": "x"}]
    mine = await add_listed_task(
        client, account_db, records, {"talk": "input", "note": "input"}, thread=THREAD
    )
    [usual] = [row for row in await mine.rows() if row["summary"] == "備註"]

    for typed in ("王小明", "王小明你好"):
        page = await mine.page(search=typed, timeZone=ZONE)
        assert (page["items"], page["total"]) == ([usual], 1)
    assert await mine.found("王小明：") == []
    assert await mine.found("早安") == []


async def test_no_placeholder_can_be_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S87] Scenario: 摘要不出現佔位字串."""
    records = [{"parts": [{"name": f"inside {n}"} for n in range(5)]}]
    mine = await add_listed_task(client, account_db, records, {"parts": "input"})

    assert [row["summary"] for row in await mine.rows()] == ["5 筆資料"]
    for typed in ("[object Object]", "{", "name", "inside 3"):
        assert await mine.found(typed) == []


async def test_an_id_is_found(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """[04-01-S103] Scenario: 用樣本 ID 搜尋."""
    records = [{"id": f"absa-{n:03}", "text": "x"} for n in range(1, 4)]
    mine = await add_listed_task(client, account_db, records, TEXT, public=ID_TEXT)

    assert await mine.found("absa-001") == [0]


async def test_what_the_summary_shows_is_what_is_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S115] Scenario: 摘要與搜尋同一份規則."""
    records = (
        b'[{"v": "words"}, {"v": 1.50}, {"v": [{}, {}, {}, {}, {}]},'
        b' {"v": {"a": 1, "b": 2, "c": 3}}, {"v": [1]},'
        b' {"talk": [{"who": "Ann", "say": "hi there"}]}]'
    )
    mine = await add_listed_task(
        client, account_db, records, {"v": "input", "talk": "input"}, thread=THREAD
    )

    chinese = [row["summary"] for row in await mine.rows()]
    english = [row["summary"] for row in await mine.rows(locale="en")]
    assert chinese == ["words", "1.50", "5 筆資料", "3 個欄位", "1 筆資料", "Ann：hi there"]
    assert english == ["words", "1.50", "5 items", "3 fields", "1 item", "Ann: hi there"]
    for record, (zh, en) in enumerate(zip(chinese, english, strict=True)):
        assert await mine.found(zh.replace("：", "")) == [record]
        assert await mine.found(en.replace(": ", ""), locale="en") == [record]
    assert await mine.found("5 筆資料", locale="en") == []
    assert await mine.found("items") == []


async def test_the_words_on_the_page_are_found_whatever_their_case(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S223] Scenario: 搜尋照畫面上的字、不分大小寫."""
    records = [
        {"id": "a", "text": "Apple Pie"},
        {"id": "b", "text": "second"},
        {"id": "c" * 245 + "zq-77", "text": "third"},
        {"id": "d", "text": "字" * 1_197 + "結尾語"},
    ]
    mine = await add_listed_task(client, account_db, records, TEXT, public=ID_TEXT)
    await _submit(account_db, mine, 1, datetime(2026, 12, 22, 2, 0, tzinfo=UTC))

    assert await mine.found(" apple ") == [0]
    assert await mine.found("Submitted", locale="en") == [1]
    assert await mine.found("Submitted") == []
    assert await mine.found("已送出", locale="en") == []
    assert await mine.found("已送出") == [1]
    assert await mine.found("zq-77") == [2]
    assert await mine.found("結尾語") == [3]


async def test_a_list_by_position_is_searched_by_position(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 用列號的清單搜得到列號: a list that shows the ``id`` is not."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    browser = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    me = await member_of(account_db, task.id, CALLER)
    other = task.annotators[0]
    holders = [me if n in (7, 17, 18) else other for n in range(1, 21)]
    await add_trial_round(account_db, task.id, holders=holders)
    mine = Listed(task, browser, me)

    page = await mine.page(search="7", timeZone=ZONE)
    assert [row["sampleId"] for row in page["items"]] == ["7", "17"]

    records = [{"id": f"row-{'abcdefghijkl'[n]}", "text": "x"} for n in range(12)]
    named = await add_listed_task(client, account_db, records, TEXT, public=ID_TEXT, email="n@x.io")
    assert await named.found("7") == []


# --- 怎麼比 ---------------------------------------------------------------------------


async def test_no_character_stands_for_others(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 萬用字元與引號照字面比對."""
    texts = ["50%", "a_b", "it's \\ ok", "500 axb", '"quoted" *']
    mine = await add_listed_task(client, account_db, [{"text": text} for text in texts], TEXT)

    found = {typed: await mine.found(typed) for typed in ("%", "_", "'", "\\", "*", '"')}

    assert found == {"%": [0], "_": [1], "'": [2], "\\": [2], "*": [4], '"': [4]}


MIXED = [
    "Straße in Köln",
    "STRASSE IN KOLN",
    "台北市 ＡＢＣ 123",
    "台灣　全形空白",
    "\U0001f600 smile \U0001f469‍\U0001f4bb",
    "İstanbul ÀÉ",
    "café decomposed",
    "café composed",
]


async def test_both_databases_find_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩種資料庫的結果相同: only A to Z have two cases here."""
    mine = await add_listed_task(client, account_db, [{"text": text} for text in MIXED], TEXT)

    found = {
        typed: await mine.found(typed)
        for typed in (
            *("straße", "STRASSE", "köln", "KÖLN", "台", "ａｂｃ", "ＡＢＣ", "　"),
            *("\U0001f600", "\U0001f4bb", "i̇stanbul", "stanbul Àé", "stanbul ÀÉ"),
            *("cafe", "café", "́", "e", "zzz"),
        )
    }

    assert found == {
        "straße": [0],
        "STRASSE": [1],
        "köln": [0],
        "KÖLN": [],
        "台": [2, 3],
        "ａｂｃ": [],
        "ＡＢＣ": [2],
        "　": list(range(8)),
        "\U0001f600": [4],
        "\U0001f4bb": [4],
        "i̇stanbul": [],
        "stanbul Àé": [],
        "stanbul ÀÉ": [5],
        "cafe": [6],
        "café": [7],
        "́": [6],
        "e": [0, 1, 4, 6, 7],
        "zzz": [],
    }


async def test_the_time_is_compared_on_the_clock_of_the_device(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S104] Scenario: 用完成時間搜尋: 07:30 in Taipei is the evening before in New York."""
    mine = await add_listed_task(client, account_db, [{"text": "a"}, {"text": "b"}], TEXT)
    await _submit(account_db, mine, 0, datetime(2026, 12, 22, 23, 30, tzinfo=UTC))
    await _submit(account_db, mine, 1, datetime(2026, 12, 22, 23, 30, tzinfo=UTC), "saved")

    assert await mine.found("2026-12-23") == [0]
    assert await mine.found("2026-12-23 07:30") == [0]
    assert await mine.found("2026-12-23", "America/New_York") == []
    assert await mine.found("2026-12-22 18:30", "America/New_York") == [0]


OLD_ZONES = {
    "Asia/Calcutta": "2026-12-23 05:00",
    "Asia/Saigon": "2026-12-23 06:30",
    "Asia/Katmandu": "2026-12-23 05:15",
    "Europe/Kiev": "2026-12-23 01:30",
    "America/Buenos_Aires": "2026-12-22 20:30",
    "US/Pacific": "2026-12-22 15:30",
}


async def test_the_old_names_a_browser_reports_are_known(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 瀏覽器回報的舊時區名稱也認得."""
    mine = await add_listed_task(client, account_db, [{"text": "a"}], TEXT)
    await _submit(account_db, mine, 0, datetime(2026, 12, 22, 23, 30, tzinfo=UTC))

    for zone, written in OLD_ZONES.items():
        assert await mine.found(written, zone) == [0], zone


def test_the_old_names_do_not_need_the_systems_own_data() -> None:
    """The production image has no old name in its system data; the package brings them."""
    code = (
        "import zoneinfo; zoneinfo.reset_tzpath(to=[]);"
        "from app.modules.task.search_rules import known_zone;"
        f"print([known_zone(name) is not None for name in {list(OLD_ZONES)!r}])"
    )
    done = subprocess.run(  # noqa: S603 - a fixed command
        [sys.executable, "-c", code], capture_output=True, text=True, check=False
    )

    assert done.stdout.strip() == repr([True] * 6), done.stderr


# --- 篩選、分頁與參數 -----------------------------------------------------------------


async def test_a_search_and_a_status_hold_together_on_every_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 搜尋加篩選翻完每一頁: 45 of 60 match, 23 of them are saved."""
    records = [{"text": f"{'match' if n < 45 else 'other'} {n}"} for n in range(60)]
    mine = await add_listed_task(
        client, account_db, records, TEXT, drawn=60, wanted=lambda places: max(places) < 60
    )
    when = datetime(2026, 12, 22, 2, 0, tzinfo=UTC)
    for record in (*range(23), 50, 51):
        await _submit(account_db, mine, record, when, "saved")
    whole = [row["datasetItemId"] for row in (await mine.page(limit=100))["items"]]

    pages = [
        await mine.page(search="MATCH", timeZone=ZONE, status="saved", limit=20, offset=offset)
        for offset in (0, 20, 40)
    ]

    assert [(page["total"], page["totalPages"]) for page in pages] == [(23, 2)] * 3
    found = [row["datasetItemId"] for page in pages for row in page["items"]]
    wanted = {str(mine.task.items[n]) for n in range(23)}
    assert found == [item for item in whole if item in wanted]
    assert (await mine.page(search="match", timeZone=ZONE))["total"] == 45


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


# --- 備妥 -----------------------------------------------------------------------------


async def test_the_list_can_be_searched_as_soon_as_it_is_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 發布之後立刻搜得到: a round, then the official run of what is left."""
    task = await add_ready_task(audit_client, audit_db, rows=30, sampling_value=20, prepared=False)
    version = await audit_db.get_one(Task, task.id, populate_existing=True)
    await _set_input(audit_db, version.current_config_version_id)
    browser = await sign_in(audit_client, audit_db, CALLER, Role(task.id, "annotator"))
    mine = Listed(task, browser, await member_of(audit_db, task.id, CALLER))
    await published(task)
    in_round = {row["summary"] for row in (await mine.page())["items"]}

    assert (await mine.page(search="text", timeZone=ZONE))["total"] == len(in_round) > 0

    await end_round(audit_db, task.id)
    await published(task, official(1))
    later = await mine.page(runType="official_run", search="TEXT", timeZone=ZONE)
    assert later["total"] == len(later["items"]) > 0
    assert not in_round & {row["summary"] for row in later["items"]}
    only_before = next(iter(in_round))
    assert not [
        row
        for row in (await mine.page(runType="official_run", search=only_before, timeZone=ZONE))[
            "items"
        ]
        if row["summary"] == only_before
    ]


async def _set_input(db: AsyncSession, version_id: uuid.UUID) -> None:
    version = await db.get_one(TaskConfigVersion, version_id)
    version.config_payload = {**version.config_payload, "field_role_map": {"text": "input"}}
    await db.commit()


async def test_a_text_that_is_not_there_is_a_fault_and_not_a_shorter_list(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 備妥的字不齊時不少找."""
    records = [{"text": f"CANARY {n}"} for n in range(5)]
    mine = await add_listed_task(client, account_db, records, TEXT)
    version = (await stored_task(account_db, mine.task.id)).current_config_version_id
    usual = await mine.page()
    await account_db.execute(
        delete(TaskItemSearchText).where(TaskItemSearchText.dataset_item_id == mine.task.items[2])
    )
    await account_db.commit()

    asked: list[dict[str, Any]] = [{"search": "canary"}, {"search": "0", "status": "submitted"}]
    with caplog.at_level(logging.INFO):
        for more in asked:
            response = await mine.ask(timeZone=ZONE, **more)
            assert_status(response, 500, "INTERNAL_ERROR")
            assert "CANARY" not in response.text

    assert await mine.page() == usual
    assert (await mine.page(status="pending"))["total"] == 5
    lines = [r.getMessage() for r in caplog.records if r.name == "app.modules.task.search_texts"]
    assert (
        lines
        == [
            f"searchTexts=missing configVersion={version} items=1 "
            "run=python -m app.scripts.fill_search_texts"
        ]
        * 2
    )
    assert "canary" not in caplog.text.lower()
