"""The tasks to pick from and the task card (spec annotation-list-access; spec 04-01 §路由上下文與
回退, §任務資訊卡).

The routes, the sign-in, the grants and the reads are real. What annotators did is written
straight to the tables until #779 can submit it; publishing and going back to draft are the real
actions where the test is about them.
"""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.modules.task.service import AnnotatorWorkReader, ShareKey
from tests.factories.tasks import add_task
from tests.support.annotation_list import (
    DRAFT,
    SENT,
    TASK,
    UNTOUCHED,
    acting_path,
    member_of,
    ok_data,
    pick,
    read_as,
    set_task,
    work_on,
)
from tests.support.publications import add_ready_task
from tests.support.task_list import BASE_TIME, Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import (
    add_official_run,
    add_trial_round,
)

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"
OPTION_KEYS = {"taskId", "taskName", "actingRole", "runType", "outputTypes", "workStats"}
STATS_KEYS = {"completionRate", "submittedToday", "averageMinutesPerItem", "allSubmitted"}


# --- 挑任務 -------------------------------------------------------------------------


async def test_a_draft_that_was_never_published_is_not_listed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 挑任務時不列從沒發布過的草稿; an archived task and a former role as well."""
    creator = await add_creator(account_db)
    names = ("Shown", "CANARY-unpublished", "CANARY-archived", "CANARY-former", "CANARY-led")
    tasks = {
        name: await add_task(
            account_db, created_by=creator, name=name, status="dry_run_in_progress"
        )
        for name in names
    }
    for name in names:
        if name != "CANARY-unpublished":
            await add_trial_round(account_db, tasks[name].id)
    caller = await sign_in(
        client,
        account_db,
        CALLER,
        Role(tasks["Shown"].id, "annotator"),
        Role(tasks["CANARY-unpublished"].id, "annotator"),
        Role(tasks["CANARY-archived"].id, "reviewer"),
        Role(tasks["CANARY-former"].id, "annotator", "disabled"),
        Role(tasks["CANARY-led"].id, "project_leader"),
    )
    archived = tasks["CANARY-archived"].id
    await set_task(account_db, archived, archived_at=BASE_TIME, archived_by_user_id=creator)

    page = await pick(caller)

    assert [item["taskName"] for item in page["items"]] == ["Shown"]
    assert page["total"] == 1
    assert "CANARY" not in repr(page)


async def test_nobody_has_an_empty_page_and_not_an_error(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    caller = await sign_in(client, account_db, CALLER)

    assert await pick(caller) == {
        "items": [],
        "total": 0,
        "limit": 20,
        "offset": 0,
        "hasMore": False,
        "totalPages": 0,
        "nextOffset": None,
    }


async def test_two_roles_in_one_task_are_two_rows(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 同一個任務兩種角色各一筆; 挑任務拿得到的."""
    creator = await add_creator(account_db)
    both = await add_task(account_db, created_by=creator, name="Both", status="completed")
    led = await add_task(account_db, created_by=creator, name="Led", status="completed")
    trial = await add_trial_round(account_db, both.id, ended=True)
    await add_trial_round(account_db, led.id, ended=True)
    caller = await sign_in(
        client,
        account_db,
        CALLER,
        Role(both.id, "reviewer"),
        Role(both.id, "annotator"),
        Role(led.id, "project_leader"),
    )
    me = await member_of(account_db, both.id, CALLER)
    official = await add_official_run(
        account_db, both.id, round_id=trial.round_id, holders=[me, me, None]
    )
    await work_on(account_db, both.id, official, [SENT])

    page = await pick(caller)

    assert [(item["taskId"], item["actingRole"]) for item in page["items"]] == [
        (str(both.id), "annotator"),
        (str(both.id), "reviewer"),
    ]
    assert page["total"] == 2
    assert all(set(item) == OPTION_KEYS for item in page["items"])
    mine, reviewed = page["items"]
    assert set(mine["workStats"]) == STATS_KEYS
    assert mine["workStats"] | {"submittedToday": 0} == {
        "completionRate": 50.0,
        "submittedToday": 0,
        "averageMinutesPerItem": None,
        "allSubmitted": False,
    }
    assert reviewed["workStats"] is None
    assert mine["runType"] == reviewed["runType"] == "official_run"
    assert mine["outputTypes"] == [
        {"key": "single_label", "name": "Single Label", "group": "single"}
    ]


async def test_the_order_is_fixed_and_paged(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 順序固定而且分頁: 25 rows, 10 of them changed at the same moment."""
    creator = await add_creator(account_db)
    roles, changed = [], {}
    for number in range(25):
        when = BASE_TIME + timedelta(days=max(number - 9, 0))
        task = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
        await add_trial_round(account_db, task.id)
        await set_task(account_db, task.id, updated_at=when)
        roles.append(Role(task.id, "annotator"))
        changed[str(task.id)] = when
    caller = await sign_in(client, account_db, CALLER, *roles)

    first, second = await pick(caller, limit=20), await pick(caller, limit=20, offset=20)
    again = await pick(caller, limit=20)

    assert first == again
    found = [item["taskId"] for item in [*first["items"], *second["items"]]]
    assert found == sorted(changed, key=lambda task: (changed[task], task), reverse=True)
    assert (len(first["items"]), first["total"], first["hasMore"]) == (20, 25, True)
    assert (len(second["items"]), second["total"], second["hasMore"]) == (5, 25, False)


async def test_a_role_the_platform_turned_off_is_left_out(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 一種角色的權限不能代替另一種."""
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
    await add_trial_round(account_db, task.id)
    caller = await sign_in(
        client, account_db, CALLER, Role(task.id, "annotator"), Role(task.id, "reviewer")
    )
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", False)

    refused = await read_as(caller, task.id, "annotator", TASK, runType="dry_run")
    page = await pick(caller)

    assert (refused.status_code, refused.json()["code"]) == (403, "PERMISSION_DENIED")
    assert [item["actingRole"] for item in page["items"]] == ["reviewer"]
    assert page["total"] == 1
    assert (await read_as(caller, task.id, "reviewer", TASK, runType="dry_run")).is_success

    await set_task_cell(matrix_db, "reviewer", "annotation.review", False)
    assert (await pick(caller))["total"] == 0


# --- 任務資訊卡 -----------------------------------------------------------------------


async def test_the_card_tells_only_the_annotators_own_part(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務資訊卡拿得到的: 10 of his items in a round of 30."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    caller = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    me = await member_of(account_db, task.id, CALLER)
    await add_trial_round(account_db, task.id, ended=True)
    holders = [me if number % 3 == 0 else task.annotators[0] for number in range(30)]
    run = await add_trial_round(account_db, task.id, item_count=30, holders=holders)
    states = [SENT] * 12 + [DRAFT] * 3 + [UNTOUCHED] * 15
    await work_on(account_db, task.id, run, states, at=utc_now())

    response = await read_as(caller, task.id, "annotator", TASK, runType="dry_run")

    data = ok_data(response)
    assert set(data) == OPTION_KEYS | {"cycleNo", "roundNo", "itemCount", "resumeDatasetItemId"}
    assert (data["cycleNo"], data["roundNo"], data["itemCount"]) == (1, 2, 10)
    assert data["workStats"] == {
        "completionRate": 40.0,
        "submittedToday": 4,
        "averageMinutesPerItem": None,
        "allSubmitted": False,
    }
    assert data["resumeDatasetItemId"] is not None
    assert not any(value == 30 for value in data.values())
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]


async def test_two_roles_read_two_different_cards(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兼任標記員與審核員時各讀各的 (the card; the list has its own test)."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    caller = await sign_in(
        client, account_db, CALLER, Role(task.id, "annotator"), Role(task.id, "reviewer")
    )
    me = await member_of(account_db, task.id, CALLER)
    run = await add_trial_round(account_db, task.id, holders=[me, me])
    await work_on(account_db, task.id, run, [SENT, SENT])

    annotated, reviewed = [
        ok_data(await read_as(caller, task.id, role, TASK, runType="dry_run"))
        for role in ("annotator", "reviewer")
    ]

    assert (annotated["itemCount"], annotated["workStats"]["allSubmitted"]) == (2, True)
    assert annotated["workStats"]["completionRate"] == 100.0
    nothing = {"itemCount": None, "workStats": None, "resumeDatasetItemId": None}
    assert reviewed == annotated | nothing | {"actingRole": "reviewer"}
    assert (reviewed["cycleNo"], reviewed["roundNo"]) == (1, 1)


async def test_a_stage_that_has_not_started_says_nothing_about_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 還沒開始的標記階段 (the card)."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    caller = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    me = await member_of(account_db, task.id, CALLER)
    await add_trial_round(account_db, task.id, holders=[me])

    data = ok_data(await read_as(caller, task.id, "annotator", TASK, runType="official_run"))

    assert (data["cycleNo"], data["roundNo"], data["itemCount"]) == (None, None, 0)
    assert (data["workStats"], data["resumeDatasetItemId"]) == (None, None)


async def test_the_name_of_an_output_type_follows_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """One the platform no longer lists is named by its key (Hard Rule 5)."""
    creator = await add_creator(account_db)
    task = await add_task(
        account_db,
        created_by=creator,
        status="dry_run_in_progress",
        outputs=["free_text", "retired_output", "single_label"],
    )
    await add_trial_round(account_db, task.id)
    caller = await sign_in(client, account_db, CALLER, Role(task.id, "reviewer"))

    names = {}
    for locale in ("en", "zh-TW"):
        data = ok_data(
            await caller.request(
                "GET",
                acting_path(task.id, "reviewer", TASK),
                params={"runType": "dry_run"},
                headers={"Accept-Language": locale},
            )
        )
        names[locale] = [each["name"] for each in data["outputTypes"]]

    assert names["en"][1:] == ["retired_output", "Single Label"]
    assert names["zh-TW"][1] == "retired_output"
    assert names["en"][0] != names["zh-TW"][0]


# --- 同一個來源 -----------------------------------------------------------------------


async def test_every_place_shows_the_same_progress(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S21][04-01-S48] Scenarios: 進度與儀表板同源; 進度與儀表板同角色同源: the card, the
    tasks to pick from and the source as the dashboard (#736) will ask it, for three tasks."""
    creator = await add_creator(account_db)
    tasks = [
        await add_task(account_db, created_by=creator, status="dry_run_in_progress")
        for _ in range(3)
    ]
    roles = [Role(task.id, "annotator") for task in tasks]
    caller = await sign_in(client, account_db, CALLER, *roles, Role(tasks[0].id, "reviewer"))
    shares = []
    for task, done in zip(tasks, (2, 5, 0), strict=True):
        me = await member_of(account_db, task.id, CALLER)
        run = await add_trial_round(account_db, task.id, holders=[me] * 5)
        await work_on(account_db, task.id, run, [SENT] * done, at=utc_now())
        shares.append(ShareKey(me, run.run_id))

    cards = [
        ok_data(await read_as(caller, task.id, "annotator", TASK, runType="dry_run"))
        for task in tasks
    ]
    picked = (await pick(caller))["items"]
    source = await AnnotatorWorkReader(account_db).read(shares, now=utc_now())

    rows = {row["taskId"]: row for row in picked if row["actingRole"] == "annotator"}
    for card, share in zip(cards, shares, strict=True):
        stats = source[share].stats
        assert stats is not None
        assert card["workStats"] == rows[card["taskId"]]["workStats"]
        assert card["workStats"] == {
            "completionRate": float(stats.completion_rate),
            "submittedToday": stats.submitted_today,
            "averageMinutesPerItem": None,
            "allSubmitted": stats.all_submitted,
        }
    assert cards[0]["workStats"]["completionRate"] == 40.0
    [reviewed] = [row for row in picked if row["actingRole"] == "reviewer"]
    assert (reviewed["taskId"], reviewed["workStats"]) == (str(tasks[0].id), None)
