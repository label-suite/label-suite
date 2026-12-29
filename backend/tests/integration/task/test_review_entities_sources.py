"""The entities a correction of relations can choose from, through the real import and routes.

Covers "修正區可以選的實體從三處來" of the spec review-workspace-access. How names are placed is in
``test_review_entities.py``; here is what is read at all, and what never leaves the dataset.
"""

import uuid
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import output
from tests.support.dialogue import THREAD
from tests.support.review_floor import add_floor
from tests.support.review_sending import Sender
from tests.support.review_workspace import UNIT, Reviewer, as_reviewer
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
TEXT = "台積電在台北設廠，鴻海也來"
PAIR = {"left": "台積電在台北", "right": "台積電在新竹"}


def _at(text: str, start: int, **more: Any) -> dict[str, Any]:
    return {"text": text, "start": start, "end": start + len(text), **more}


LINK = {"subject": _at("台積電", 0), "relation": _at("在", 3), "object": _at("設廠", 6)}
"""What the annotator submits: one end is an entity he saw, the other another piece of the text."""


async def _unit(
    client: httpx.AsyncClient,
    db: AsyncSession,
    record: Mapping[str, Any],
    roles: Mapping[str, str],
    *,
    triples: Sequence[dict[str, Any]] = (LINK,),
    spans: Sequence[dict[str, Any]] | None = None,
    **config: Any,
) -> tuple[Reviewer, uuid.UUID]:
    """Submit relations on ``record`` and return its reviewer and the unit.

    Args:
        client: The test client.
        db: The test session; committed.
        record: The item; every column of it is public.
        roles: The roles of its columns.
        triples: The relations that are submitted.
        spans: The entities, when the task marks them too.
        config: Other keys of the settings.
    """
    outputs = (RELATIONS,) if spans is None else (ENTITIES, RELATIONS)
    file = source_file([dict(record)] * 2, public=list(record))
    floor = await add_floor(
        client, db, reviewers=1, slots=0, kind="dry_run", files=[file], outputs=outputs
    )
    await set_config(db, floor.ready.id, field_role_map=dict(roles), **config)
    who = floor.annotators[0]
    [slot] = (await add_trial_round(db, floor.ready.id, holders=[who.member])).slots
    floor.holders[slot] = who
    sent = [output(RELATIONS, {"triples": list(triples)})]
    if spans is not None:
        sent.insert(0, output(ENTITIES, {"spans": list(spans)}))
    response = await floor.write(slot, *sent)
    assert response.status_code == 200, response.text
    return await as_reviewer(client, floor, floor.reviewers[0]), slot


SEEN = [
    {
        "e1": _at("台積電", 0),
        "rel": _at("在", 3),
        "e2": _at("台北", 4),
    }
]
"""A relation the dataset gives; its ends are the two entities the annotator saw."""

RECORD = {"text": TEXT, "links": SEEN, "names": [{"text": "鴻海", "label": "aspect"}]}
THREE = [_at("台積電", 0), _at("台北", 4), _at("設廠", 6)]
FOURTH = _at("鴻海", 9, label="aspect")


@pytest.mark.parametrize("role", ["input", "evidence", "output", None])
async def test_the_three_places_give_one_list(
    client: httpx.AsyncClient, account_db: AsyncSession, role: str | None
) -> None:
    """Scenario: 三處合起來給一份實體: only an input or a reference is a third place."""
    roles = {"text": "input", "links": "output"} | ({} if role is None else {"names": role})
    record = RECORD | {"entities": [{"text": "也來", "label": "CANARY"}]}
    if role == "input":
        # A list of objects in an input is a dialogue nobody can mark.
        record["names"] = ["鴻海"]
    jia, slot = await _unit(client, account_db, record, roles, prefill_fields={ENTITIES: "names"})

    response = await jia.ask(UNIT, unit=slot)

    told = response.json()["data"]
    is_used = role in ("input", "evidence")
    fourth = _at("鴻海", 9) if role == "input" else FOURTH
    assert told["entities"] == [*THREE, *([fourth] if is_used else [])]
    assert told["answer"]["outputs"][0]["value"] == {"triples": [LINK]}
    assert "CANARY" not in response.text
    if not is_used:
        assert "names" not in response.text
        assert "aspect" not in response.text


async def test_whoever_changes_his_review_can_choose_from_them_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種畫面拿得到的: they are there in his own dispute, and gone once settled."""
    roles = {"text": "input", "links": "output"}
    jia, slot = await _unit(client, account_db, RECORD, roles)
    before = (await jia.unit(slot))["entities"]
    rae = Sender(jia)

    await rae.sent(slot, {RELATIONS: {"decision": "bypass"}})
    disputed = await jia.unit(slot)
    await rae.sent(slot)

    assert before == THREE
    assert (disputed["branch"], disputed["entities"]) == ("own_dispute", before)
    assert (await jia.unit(slot))["entities"] == []


async def test_nothing_is_declared(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """A column is no source because of its name."""
    roles = {"text": "input", "names": "evidence"}

    jia, slot = await _unit(client, account_db, RECORD, roles)

    assert (await jia.unit(slot))["entities"] == [_at("台積電", 0), _at("設廠", 6)]


async def test_a_column_that_lacks_a_value_somewhere_is_no_source(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """整份資料集每一筆都有值: the item itself has one, and nothing says why it is not used."""
    db = account_db
    record = {"text": TEXT, "names": ["鴻海"]}
    file = source_file([record, {"text": TEXT, "names": None}], public=["text", "names"])
    floor = await add_floor(
        client, db, reviewers=1, slots=0, kind="dry_run", files=[file], outputs=(RELATIONS,)
    )
    roles = {"text": "input", "names": "evidence"}
    declared = {ENTITIES: "names"}
    await set_config(db, floor.ready.id, field_role_map=roles, prefill_fields=declared)
    who = floor.annotators[0]
    [slot] = (await add_trial_round(db, floor.ready.id, holders=[who.member])).slots
    floor.holders[slot] = who
    await floor.write(slot, output(RELATIONS, {"triples": [LINK]}))
    jia = await as_reviewer(client, floor, floor.reviewers[0])

    assert (await jia.unit(slot))["entities"] == [_at("台積電", 0), _at("設廠", 6)]


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        pytest.param(
            "台積電",
            [_at("台積電", 0, segment=0), _at("台積電", 0, segment=1)],
            id="宣告的實體在兩段都找到",
        ),
        pytest.param("新竹", [_at("新竹", 4, segment=1)], id="宣告的實體只在一段找到"),
        pytest.param("高雄", [{"text": "高雄"}], id="宣告的實體兩段都找不到"),
    ],
)
async def test_a_declared_entity_in_a_pair(
    client: httpx.AsyncClient, account_db: AsyncSession, name: str, expected: list[dict[str, Any]]
) -> None:
    ends = [_at("在", 3, segment=number) for number in (0, 1, 0)]
    link = dict(zip(("subject", "relation", "object"), ends, strict=True))

    jia, slot = await _unit(
        client,
        account_db,
        PAIR | {"names": [name]},
        {"left": "input", "right": "input", "names": "evidence"},
        triples=[link],
        item_names=["前", "後"],
        prefill_fields={ENTITIES: "names"},
    )

    assert (await jia.unit(slot))["entities"] == [_at("在", 3, segment=0), *expected]


async def test_in_a_dialogue_nothing_is_guessed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串裡出現好幾次的不猜."""
    talk = [{"text": "今天很熱"}, {"text": "昨天很熱"}, {"text": "😀去台北"}]
    part = {"text": "很", "start": 2, "end": 3, "utterance": 1}

    jia, slot = await _unit(
        client,
        account_db,
        {"talk": talk, "names": ["台北", "很熱"]},
        {"talk": "input", "names": "input"},
        triples=[{"subject": part, "relation": part, "object": part}],
        thread_field_map=dict(THREAD),
        prefill_fields={ENTITIES: "names"},
    )

    assert (await jia.unit(slot))["entities"] == [
        part,
        _at("台北", 2, utterance=3),
        {"text": "很熱"},
    ]


@contextmanager
def _sent(engine: Engine) -> Iterator[list[str]]:
    """Collect every statement with its values."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        seen.append(f"{statement} {values!r}")

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


@pytest.mark.parametrize("has_entities", [True, False], ids=["entities too", "an output"])
async def test_what_is_the_answer_or_may_not_be_shown_is_not_even_asked_for(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    has_entities: bool,
) -> None:
    """Scenario: 有實體辨識時不讀宣告的欄位; nor one that is an output, in any task."""
    marks = [{"text": "鴻海", "label": "CANARY-label"}]
    jia, slot = await _unit(
        client,
        account_db,
        {"text": TEXT, "CANARY-names": marks},
        {"text": "input"} | ({} if has_entities else {"CANARY-names": "output"}),
        spans=[_at("台積電", 0, label="target")] if has_entities else None,
        prefill_fields={ENTITIES: "CANARY-names"},
    )

    with _sent(app.state.engine.sync_engine) as sent:
        response = await jia.ask(UNIT, unit=slot)

    entities = [] if has_entities else [_at("台積電", 0), _at("設廠", 6)]
    assert response.json()["data"]["entities"] == entities
    assert not [each for each in sent if "CANARY" in each]
    assert "CANARY" not in response.text
    assert "CANARY" not in caplog.text
