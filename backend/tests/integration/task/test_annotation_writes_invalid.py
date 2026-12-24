"""An answer that does not fit the settings or the item (spec annotation-submission; api-contract
§``ANNOTATION_INVALID``).

What is wrong with which answer is in ``tests/unit/task/test_answer_check.py``; this is about the
settings and the text of a real task, and that a refusal repeats and leaves nothing.
"""

import io
import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from tests.factories.datasets import source_file
from tests.support.annotation_workspace import add_workspace
from tests.support.annotation_writes import ACTIONS, Action, Desk, add_desk, label, output, stored
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_action = pytest.mark.parametrize("action", ACTIONS)


async def test_everything_that_is_wrong_is_told_at_once_and_nothing_that_was_written(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 好幾種錯誤一次回報."""
    desk = await add_desk(
        client, account_db, "single_label", "single_dimension", "entity_recognition"
    )
    spans = [
        {"label": "target", "text": "Ann", "start": 0, "end": 3},
        {"label": "aspect", "text": "CANARY-past", "start": 15, "end": 26},
    ]
    before = await stored(account_db)
    log = capture_logs(app.state.settings)

    refused = await desk.send(
        "submission",
        output("single_label", bypassed=True),
        output("single_dimension"),
        output("entity_recognition", {"spans": spans}),
    )

    body = assert_status(refused, 400, "ANNOTATION_INVALID")
    assert body["data"] is None
    assert [(each["location"], each["field"], each["code"]) for each in body["errors"]] == [
        ("body", "outputs.0.bypassReason", "bypass_reason_required"),
        ("body", "outputs.1", "required"),
        ("body", "outputs.2.value.spans.1", "out_of_text"),
    ]
    assert "CANARY" not in refused.text + log.getvalue()
    assert await stored(account_db) == before


@each_action
@pytest.mark.parametrize(
    ("answer", "field", "code"),
    [
        (
            output(
                "entity_recognition",
                {"spans": [{"label": "target", "text": "Rome.!", "start": 15, "end": 21}]},
            ),
            "outputs.0.value.spans.0",
            "out_of_text",
        ),
        (output("entity_recognition", {"spans": None}), "outputs.0.value.spans", "invalid_shape"),
        (label(), "outputs.0.outputType", "unknown_option"),
    ],
)
async def test_a_draft_is_held_to_the_text_and_the_settings_too(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    action: Action,
    answer: dict[str, Any],
    field: str,
    code: str,
) -> None:
    """Scenario: 草稿裡有超出原文的範圍."""
    desk = await add_desk(client, account_db, "entity_recognition")
    before = await stored(account_db)

    body = assert_status(await desk.send(action, answer), 400, "ANNOTATION_INVALID")

    assert (field, code) in [(each["field"], each["code"]) for each in body["errors"]]
    assert await stored(account_db) == before


@each_action
@pytest.mark.parametrize(
    "config",
    [
        pytest.param({"output_configs": {}}, id="no settings at all"),
        pytest.param({"output_configs": {"single_label": {"label_options": []}}}, id="no label"),
        pytest.param({"outputs": ["single_label", "CANARY-gone"]}, id="a type nobody knows"),
        pytest.param({"outputs": []}, id="no output type"),
    ],
)
async def test_settings_that_are_missing_or_broken_take_no_answer(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action, config: dict[str, Any]
) -> None:
    desk = await add_desk(client, account_db, config=config)
    before = await stored(account_db)

    body = assert_status(await desk.send(action, label()), 400, "ANNOTATION_INVALID")

    assert [(each["field"], each["code"]) for each in body["errors"]] == [
        ("outputs", "settings_incomplete")
    ]
    assert "CANARY" not in json.dumps(body)
    assert await stored(account_db) == before


@each_action
async def test_marks_in_a_conversation_have_to_wait(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    turns = [{"who": "A", "text": "Ann met Bob."}]
    file = source_file([{"id": f"r{n}", "text": turns} for n in range(2)], public=["id", "text"])
    mine = await add_workspace(client, account_db, [file], outputs=("entity_recognition",))
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    desk = Desk(mine, run, account_db)
    before = await stored(account_db)

    spans = {"spans": [{"label": "target", "text": "Ann", "start": 0, "end": 3}]}
    body = assert_status(
        await desk.send(action, output("entity_recognition", spans)), 400, "ANNOTATION_INVALID"
    )

    assert [each["code"] for each in body["errors"]] == ["not_answerable_yet"]
    assert await stored(account_db) == before
