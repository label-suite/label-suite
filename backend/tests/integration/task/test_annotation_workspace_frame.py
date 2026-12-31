"""The frame of the annotation workspace (spec annotation-workspace-access "外框只有列出的欄位",
"設定、樣本與指引都讀凍結的那一份").

What annotators did is written straight to the tables until #1317 can submit it.
"""

import io
import logging
import uuid
from collections.abc import Callable

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.account.models import User
from app.modules.task.models import TaskRunCycle
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_guideline import asset, confirm, current_guideline
from tests.support.annotation_list import (
    DRAFT,
    ITEMS,
    SENT,
    TASK,
    exclude_slot,
    ok_data,
    read_as,
    set_config,
    set_task,
    work_on,
)
from tests.support.annotation_workspace import (
    FRAME,
    add_workspace,
    hand_over,
    save_guideline,
)
from tests.support.frozen_settings import default_fragments
from tests.support.leak_scan import sent_statements
from tests.support.trial_rounds import add_official_run, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

STAGE_ITEMS = 30
RECORDS = 200


def told_of(response: httpx.Response) -> str:
    """Return everything a response says, its headers included."""
    return f"{response.headers.multi_items()} {response.text}"


async def test_the_frame_has_the_listed_fields_and_counts_only_ones_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 外框拿得到的: the second round, 10 of 30 items of 200, 4 submitted."""
    mine = await add_workspace(client, account_db, rows=RECORDS)
    task_id, other = mine.task.id, mine.task.annotators[0]
    await save_guideline(account_db, task_id, annotator="先讀完。\n再判斷。")
    await add_trial_round(account_db, task_id, holders=[mine.member] * 3, ended=True)
    holders = [other, other, *[mine.member] * 10, other]
    run = await add_trial_round(account_db, task_id, item_count=STAGE_ITEMS, holders=holders)
    await work_on(account_db, task_id, run, [SENT] * 6 + [DRAFT])
    third = mine.task.items[3 + 2 + 2]

    response = await mine.ask(FRAME, datasetItemId=str(third))
    data = ok_data(response)

    assert data == {
        "taskName": "Publication task",
        "outputTypes": data["outputTypes"],
        "itemNames": [],
        "itemCount": 10,
        "submittedCount": 4,
        "guidelineText": "先讀完。\n再判斷。",
        "currentItem": {"datasetItemId": str(third), "position": 3},
        "guidelineId": str(await current_guideline(account_db, task_id)),
        "guidelineFiles": [],
        "guidelineConfirmationRequired": False,
        "cycleNo": 1,
        "roundNo": 2,
    }
    assert [set(each) for each in data["outputTypes"]] == [
        {
            "key",
            "name",
            "group",
            "preview",
            "showsPreviewTitle",
            "rendersInput",
            "rendersEvidence",
            "entitySource",
            "allowsBypass",
            "fields",
            "settings",
            "answerRules",
        }
    ]
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    assert "ETag" not in response.headers


async def test_output_types_are_named_in_the_language_and_may_be_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await add_workspace(client, account_db, outputs=("free_text", "single_label"))
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    chinese, english = [
        (await mine.frame(locale=locale))["outputTypes"] for locale in ("zh-TW", "en")
    ]

    assert [each["key"] for each in chinese] == ["free_text", "single_label"]
    assert [each["key"] for each in english] == ["free_text", "single_label"]
    assert [each["name"] for each in chinese] != [each["name"] for each in english]

    await set_config(account_db, mine.task.id, outputs=[])
    assert (await mine.frame())["outputTypes"] == []


async def test_each_output_type_has_its_declared_settings_and_no_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種輸出類型只給登錄的設定."""
    keys = ("single_label", "single_dimension", "sequence_tagging")
    mine = await add_workspace(client, account_db, outputs=keys)
    configs = default_fragments(*keys)
    configs["single_label"]["CANARY-key"] = "CANARY-value"
    configs["single_label"]["allow_bypass"] = False
    configs["sequence_tagging"]["allow_bypass"] = False
    labels = configs["single_label"]["label_options"]
    await set_config(account_db, mine.task.id, output_configs=configs)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    frame = await mine.frame()

    label, dimension, tagging = frame["outputTypes"]
    assert [each["key"] for each in frame["outputTypes"]] == list(keys)
    assert label["fields"] == [
        {"key": "label_options", "kind": "label_list", "dimensionKeys": None}
    ]
    assert label["settings"] == {"label_options": labels}
    assert (label["preview"], label["entitySource"]) == ("single_choice", None)
    assert dimension["fields"][0]["dimensionKeys"] == {
        "name": "dimension_name",
        "min": "min",
        "max": "max",
        "step": "step",
    }
    assert set(dimension["settings"]) == {"dimension_name", "min", "max", "step"}
    assert (tagging["showsPreviewTitle"], tagging["rendersInput"]) == (False, True)
    assert [each["allowsBypass"] for each in frame["outputTypes"]] == [False, True, True]
    assert frame["itemNames"] == []
    nothing = dict.fromkeys(
        ("maxPaths", "overlapSetting", "labelSetting", "lengthSetting", "selectionSetting")
    ) | {"positionsRequired": False}
    assert [each["answerRules"] for each in frame["outputTypes"]] == [
        nothing | {"maxPaths": 1, "labelSetting": "label_options"},
        nothing,
        nothing | {"positionsRequired": True, "labelSetting": "entities"},
    ]


async def test_a_pair_has_two_names_and_an_empty_one_stays_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await add_workspace(client, account_db)
    await set_config(account_db, mine.task.id, input_type="item_pair", item_names=["前提", ""])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    assert (await mine.frame())["itemNames"] == ["前提", ""]


async def test_incomplete_settings_leave_no_output_type_and_tell_only_the_log(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[04-02-S05] Scenario: 設定不完整時的外框."""
    keys = ("single_label", "free_text")
    mine = await add_workspace(client, account_db, outputs=keys)
    configs = default_fragments(*keys)
    configs["single_label"]["label_options"] = [{"name": "CANARY-label"}]
    del configs["free_text"]["input_instruction"]
    await set_config(account_db, mine.task.id, output_configs=configs)
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    log = capture_logs(app.state.settings)

    response = await mine.ask(FRAME)

    data = ok_data(response)
    assert data["outputTypes"] == []
    assert (data["itemCount"], data["currentItem"]["position"]) == (1, 1)
    assert not any(word in response.text for word in ("free_text", "missing", "instruction"))
    [told] = [line for line in log.getvalue().splitlines() if "settings incomplete" in line]
    cycle = await account_db.get_one(TaskRunCycle, run.cycle_id)
    assert str(cycle.config_version_id) in told
    assert "outputType=free_text reason=missing_setting" in told
    assert "CANARY" not in log.getvalue()


async def test_what_is_marked_is_not_in_the_frame(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenarios: 外框裡完全沒有的; 標記員只看得到標記員那一組說明."""
    db = account_db
    mine = await add_workspace(client, db, rows=RECORDS)
    user = await add_user(db, email="CANARY-other@example.com", plain=None)
    await db.execute(update(User).where(User.id == user.id).values(name="CANARY-NAME"))
    other = (await add_membership(db, task_id=mine.task.id, user_id=user.id)).id
    mine_only = [asset("a.pdf", object_key="CANARY-KEY", uploaded_at="CANARY-TIME")]
    assets = [asset("CANARY-FILE.md", object_key="CANARY-KEY")]
    await save_guideline(db, mine.task.id, annotator="CANARY-OLD", reviewer="CANARY-OLD-REVIEW")
    await save_guideline(
        db,
        mine.task.id,
        annotator="甲",
        reviewer="CANARY-REVIEW 乙",
        annotator_guideline_assets=mine_only,
        reviewer_guideline_assets=assets,
    )
    await set_config(
        db,
        mine.task.id,
        config_file_name="CANARY-CONFIG.json",
        dataset_record_count=RECORDS,
        list_title="CANARY-TITLE",
        something_new={"CANARY-SETTING": "CANARY-SETTING"},
        prefill_fields={"entity_recognition": "CANARY-DECLARED"},
        categories=["CANARY-CATEGORY"],
    )
    await set_task(db, mine.task.id, target_agreement_overrides={"single_label": 0.7341})
    run = await add_trial_round(
        db, mine.task.id, item_count=STAGE_ITEMS, holders=[mine.member] * 2 + [other] * 5
    )
    await work_on(db, mine.task.id, run, [SENT, None, SENT, SENT, SENT])
    await confirm(db, user.id, await current_guideline(db, mine.task.id))
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    response = await mine.ask(FRAME)

    data = ok_data(response)
    assert data["guidelineText"] == "甲"
    assert data["guidelineFiles"] == [
        {"index": 0, "fileName": "a.pdf", "mediaType": "application/pdf"}
    ]
    assert "734173417" not in told_of(response)
    assert (data["itemCount"], data["submittedCount"]) == (2, 1)
    told = told_of(response)
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    for text in (told, logged):
        assert "CANARY" not in text
        assert "乙" not in text
    numbers = {data["itemCount"], data["submittedCount"], data["currentItem"]["position"]}
    assert not {STAGE_ITEMS, RECORDS} & numbers
    assert "0.7341" not in told


async def test_an_item_that_is_not_ones_own_is_replaced_without_a_word(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 帶來的那一筆不能用."""
    mine = await add_workspace(client, account_db)
    items, other = mine.task.items, mine.task.annotators[0]
    await add_trial_round(account_db, mine.task.id, holders=[mine.member], ended=True)
    run = await add_trial_round(
        account_db, mine.task.id, holders=[other, mine.member, mine.member, mine.member]
    )
    await exclude_slot(account_db, run.slots[1])
    first = {"datasetItemId": str(items[3]), "position": 1}

    told = [
        (await mine.ask(FRAME, **({} if wanted is None else {"datasetItemId": wanted}))).json()
        for wanted in (
            None,
            str(uuid.uuid4()),
            str(items[1]),
            str(items[0]),
            str(items[2]),
            "not-an-id",
            "",
            "x" * 5000,
        )
    ]

    assert all(each["data"] == told[0]["data"] for each in told)
    assert told[0]["data"]["currentItem"] == first
    assert told[0]["data"]["itemCount"] == 2
    assert (await mine.frame(items[4]))["currentItem"]["position"] == 2


async def test_without_any_item_everything_is_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一筆都沒有; the instructions are not told either."""
    mine = await add_workspace(client, account_db)
    task_id, other = mine.task.id, mine.task.annotators[0]
    await set_task(account_db, task_id, force_guideline=True)
    files = [asset("CANARY-FILE.pdf")]
    await save_guideline(
        account_db, task_id, annotator="CANARY-TEXT", annotator_guideline_assets=files
    )
    await add_trial_round(account_db, task_id, item_count=STAGE_ITEMS, holders=[other] * 3)
    nothing = {
        "taskName": "Publication task",
        "outputTypes": (await mine.frame())["outputTypes"],
        "itemNames": [],
        "itemCount": 0,
        "submittedCount": 0,
        "guidelineText": "",
        "currentItem": None,
        "guidelineId": None,
        "guidelineFiles": [],
        "guidelineConfirmationRequired": False,
        "cycleNo": None,
        "roundNo": None,
    }

    assert await mine.frame(mine.task.items[0]) == nothing | {"cycleNo": 1, "roundNo": 1}
    assert await mine.frame(runType="official_run") == nothing
    await add_trial_round(account_db, task_id, holders=[mine.member])
    assert (await mine.frame())["itemCount"] == 1
    await close_current_cycle(account_db, task_id)
    assert await mine.frame() == nothing


async def test_each_run_keeps_the_guideline_it_was_published_with(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 說明另存新版; the official run has its own."""
    mine = await add_workspace(client, account_db)
    task_id = mine.task.id
    await save_guideline(account_db, task_id, annotator="first")
    trial = await add_trial_round(account_db, task_id, holders=[mine.member], ended=True)
    await save_guideline(account_db, task_id, annotator="second")

    assert (await mine.frame())["guidelineText"] == "first"

    await add_official_run(account_db, task_id, round_id=trial.round_id, holders=[mine.member] * 2)
    await save_guideline(account_db, task_id, annotator="third")
    await set_task(account_db, task_id, status="completed")

    official = await mine.frame(runType="official_run")
    assert (official["guidelineText"], official["itemCount"]) == ("second", 2)
    assert ((await mine.frame())["guidelineText"], (await mine.frame())["itemCount"]) == (
        "first",
        1,
    )


async def test_the_counts_are_those_of_the_list_for_each_annotator(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await add_workspace(client, account_db)
    task_id, other = mine.task.id, mine.task.annotators[0]
    run = await add_trial_round(
        account_db, task_id, holders=[mine.member, other, mine.member, mine.member]
    )
    await work_on(account_db, task_id, run, [SENT, SENT, SENT, DRAFT])
    await hand_over(account_db, run.slots[3], other)

    frame = await mine.frame()
    card, page = [
        ok_data(await read_as(mine.browser, task_id, "annotator", part, runType="dry_run"))
        for part in (TASK, ITEMS)
    ]

    assert frame["itemCount"] == card["itemCount"] == page["total"] == 2
    assert frame["submittedCount"] == 2
    listed = [row["datasetItemId"] for row in page["items"]]
    for position, item in enumerate(listed, start=1):
        assert (await mine.frame(item))["currentItem"] == {
            "datasetItemId": item,
            "position": position,
        }


async def test_the_frame_and_the_question_name_the_round_they_were_read_from(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 說得出是哪一個回合: the next round, the official run, and both again after the task
    went back to draft never have the numbers of another run; the round comes with the task, in the
    statement that finds the run."""
    mine = await add_workspace(client, account_db)
    task_id = mine.task.id
    seen = []

    async def look(run_type: str) -> None:
        frame = await mine.frame(runType=run_type)
        with sent_statements(app.state.engine.sync_engine) as sent:
            question = await mine.question(frame["currentItem"]["datasetItemId"], runType=run_type)
        numbers = (frame["cycleNo"], frame["roundNo"])
        assert (question["cycleNo"], question["roundNo"]) == numbers
        assert len([each for each in sent if "cycle_no" in each and "round_no" in each]) == 1
        shown = ok_data(await read_as(mine.browser, task_id, "annotator", TASK, runType="dry_run"))
        assert shown["cycleNo"] == numbers[0]
        seen.append((run_type, *numbers))

    await add_trial_round(account_db, task_id, holders=[mine.member], ended=True)
    await look("dry_run")
    await close_current_cycle(account_db, task_id)
    await add_trial_round(account_db, task_id, holders=[mine.member], ended=True)
    await look("dry_run")
    row = await add_trial_round(account_db, task_id, holders=[mine.member], ended=True)
    await look("dry_run")
    await add_official_run(account_db, task_id, round_id=row.round_id, holders=[mine.member])
    await look("official_run")
    await look("dry_run")

    assert seen == [
        ("dry_run", 1, 1),
        ("dry_run", 2, 1),
        ("dry_run", 2, 2),
        ("official_run", 2, None),
        ("dry_run", 2, 2),
    ]
