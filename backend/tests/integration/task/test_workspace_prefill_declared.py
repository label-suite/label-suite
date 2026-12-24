"""Prefills from a declared column (spec annotation-prefill 「宣告的預填欄位從嚴守門」).

No page can declare one yet, so the tests put it into the stored settings.
"""

import json

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_prefills import (
    ENTITIES,
    LABEL,
    MARK,
    RELATIONS,
    SPAN,
    TRIPLE,
    prefilled,
    records_file,
    told_by,
)
from tests.support.annotation_workspace import FRAME, QUEUE

pytestmark = pytest.mark.integration

ROLES = {"text": "input", "y": "output"}


async def test_a_column_is_not_a_source_because_of_its_name(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S133] Scenario: 預填只讀宣告的欄位, with a text and with a list of objects."""
    for number, text in enumerate(("t", [{"text": "hi"}])):
        records = [{"text": text, "entities": [SPAN]}] * 2
        mine = await prefilled(
            client,
            account_db,
            records,
            [ENTITIES, RELATIONS],
            {"text": "input"},
            email=f"caller{number}@example.com",
        )

        responses = [await mine.ask(f"{QUEUE}/{item}") for item in mine.task.items]

        assert all(each.json()["data"]["prefills"] == [] for each in responses)
        assert not any("entities" in each.text for each in responses)


@pytest.mark.parametrize(
    ("role", "declared"),
    [("output", "marks"), (None, "marks"), ("", "marks"), ("evidence", "CANARY-no-column")],
    ids=["an output", "no role", "a blank role", "no such column"],
)
async def test_a_declared_column_that_may_not_be_used_is_nottold_by(
    client: httpx.AsyncClient, account_db: AsyncSession, role: str | None, declared: str
) -> None:
    """[04-02-S134][04-02-S135] The output column of the same shape does not take its place."""
    records = [{"text": "t", "marks": [{**SPAN, "label": "CANARY"}], "fits": [SPAN]}] * 2
    roles = {"text": "input", "fits": "output"} | ({} if role is None else {"marks": role})
    mine = await prefilled(
        client, account_db, records, [ENTITIES], roles, prefill_fields={ENTITIES: declared}
    )

    response = await mine.ask(f"{QUEUE}/{mine.task.items[0]}")

    assert response.json()["data"]["prefills"] == []
    if role != "evidence":
        assert "CANARY" not in response.text
        assert "marks" not in response.text


async def test_a_protected_column_cannot_be_declared(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S137] The types of a column that did not pass are nowhere either."""
    links = [{**TRIPLE, "relation_type": "CANARY-type"}]
    file = records_file([{"text": "t", "CANARY-links": links}] * 2, answer=["CANARY-links"])
    mine = await prefilled(
        client,
        account_db,
        [file],
        [RELATIONS],
        {"text": "input", "CANARY-links": "evidence"},
        prefill_fields={RELATIONS: "CANARY-links"},
    )

    frame, question = await mine.ask(FRAME), await mine.question(mine.task.items[0])

    assert question["prefills"] == []
    assert "CANARY" not in frame.text
    assert "CANARY-type" not in json.dumps(question)


async def test_a_declared_reference_is_the_only_source(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S136][04-02-S366] Scenarios: 宣告欄位用途是背景參考就載入;
    有宣告預填欄位就不看輸出欄位."""
    records = [
        {
            "text": "t",
            "ref": [SPAN],
            "entities": [{**SPAN, "label": "CANARY-named"}],
            "out": [{**SPAN, "label": "CANARY-output"}],
        }
    ] * 2
    roles = {"text": "input", "ref": "evidence", "out": "output"}
    mine = await prefilled(
        client, account_db, records, [ENTITIES], roles, prefill_fields={ENTITIES: "ref"}
    )

    response = await mine.ask(f"{QUEUE}/{mine.task.items[0]}")

    data = response.json()["data"]
    assert data["prefills"] == [
        {"outputType": ENTITIES, "value": {"shape": "spans", "value": [MARK]}}
    ]
    assert [each["name"] for each in data["fields"]] == ["text", "ref"]
    assert "CANARY" not in response.text
    assert "entities" not in response.text


async def test_an_input_of_objects_takes_its_entities_only_from_a_declared_column(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    records = [{"talk": [{"text": "hi"}], "marks": [SPAN], "links": [TRIPLE], "y": "a"}] * 2
    roles = {"talk": "input", "marks": "output", "links": "output", "y": "output"}
    mine = await prefilled(client, account_db, records, [ENTITIES, RELATIONS, LABEL], roles)

    assert [set(each) for each in await told_by(mine)] == [{LABEL}] * 2
