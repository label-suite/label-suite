"""What a reviewer's list says of the answers (spec 04-01 §審核員的處理狀況與逐列統計).

Covers "標記結果是那一列本人的答案", "標記分布統計以樣本計算" and "評分依偏差幾個標準差著色" of the
spec review-unit-list, the platform's half. The answers are made up and hold no ground-truth answer
(Hard Rule 6).
"""

import json
import logging
import math
import uuid
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_statistics import OutputTally
from app.modules.task.models import AnnotationRecord
from tests.support.frozen_settings import default_fragments
from tests.support.invented_outputs import probe_outputs
from tests.support.review_list import (
    another,
    ask,
    listed,
    own_floor,
    spans,
    stored,
    triples,
)
from tests.support.review_sending import really_review
from tests.support.review_workspace import Reviewer
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

ONE, MANY = "single_label", "multi_label"
SCORE, SCORES = "single_dimension", "multi_dimension"


async def _answered(who: Reviewer, *answers: list[dict[str, Any]], at: int = 0) -> list[uuid.UUID]:
    """Let one annotator after the other answer an item; the units are the reviewer's."""
    slot = who.floor.slots[at]
    return [
        (await another(who.floor, slot, f"p{number}", who.member, outputs=answer))[0]
        for number, answer in enumerate(answers)
    ]


def _label(name: str, kind: str = ONE) -> dict[str, Any]:
    return stored(kind, {"paths": [[name]]})


def _score(**values: float) -> dict[str, Any]:
    kind = SCORE if set(values) == {"score"} else SCORES
    scores = [{"dimension": name, "value": value} for name, value in values.items()]
    return stored(kind, {"scores": scores})


async def _reviews(who: Reviewer, **how: Any) -> list[dict[str, Any]]:
    rows = (await listed(who, **how))["items"]
    assert {row["review"]["answersDeferred"] for row in rows} <= {False}
    return [row["review"] for row in rows]


def _lines(reviews: list[dict[str, Any]], output: int = 0) -> list[Any]:
    return [review["results"][output]["lines"] for review in reviews]


async def test_each_row_has_the_answer_of_its_own_annotator(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S119] 標記結果是那一列本人的, also once the unit is settled."""
    jia = await own_floor(client, account_db, ONE)
    units = await _answered(jia, [_label("positive")], [_label("negative")], [_label("neutral")])
    await really_review(jia.floor, units[1], jia.member, settled=True)

    assert _lines(await _reviews(jia)) == [[["positive"]], [["negative"]], [["neutral"]]]


async def test_the_statistics_are_of_the_item_and_the_same_in_each_row(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S120] 分布統計同一樣本各列相同: also what is not on his list counts."""
    jia = await own_floor(client, account_db, ONE, slots=2)
    slot, other = jia.floor.slots
    for name, answer, reviewer in (
        ("a", "positive", jia.member),
        ("b", "negative", jia.floor.reviewers[1]),
        ("c", "positive", jia.member),
    ):
        await another(jia.floor, slot, name, reviewer, outputs=[_label(answer)])
    await another(jia.floor, other, "d", jia.member, outputs=[_label("neutral")])

    first, second, third = [review["statistics"] for review in await _reviews(jia)]

    expected = {
        "outputType": ONE,
        "presentation": "labels",
        "counts": [{"name": "positive", "count": 2}, {"name": "negative", "count": 1}],
        "hasMore": False,
        "dimensions": [],
    }
    assert first == second == [expected]
    assert third[0]["counts"] == [{"name": "neutral", "count": 1}]


async def test_statistics_and_colours_do_not_wait_for_the_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S191] 還沒審完也看得到統計與顏色."""
    jia = await own_floor(client, account_db, SCORE)
    await _answered(jia, *([_score(score=value)] for value in (1, 1, 5)))

    reviews = await _reviews(jia)

    assert all(review["statistics"][0]["dimensions"] for review in reviews)
    assert [review["results"][0]["tone"] for review in reviews] == ["within", "within", "over_one"]


async def test_the_statistics_are_those_of_the_shared_computation(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S192] 分布統計清單與任務詳情同源: not rounded, and one dimension has no name."""
    jia = await own_floor(client, account_db, SCORE, SCORES)
    given = [(4, 4, 1), (4, 7, 2), (5, 9, 9)]
    await _answered(jia, *([_score(score=s), _score(valence=v, arousal=a)] for s, v, a in given))

    one, several = (await _reviews(jia))[0]["statistics"]

    tally = OutputTally("scores", dimensions=["score"])
    for score, *_ in given:
        tally.add({"scores": [{"dimension": "score", "value": score}]}, bypassed=False)
    [expected] = tally.result().dimensions
    [dimension] = one["dimensions"]
    assert dimension.pop("name") is None
    assert dimension == {
        name: getattr(expected, name) for name in ("mean", "std", "lower", "upper")
    }
    assert math.isclose(dimension["std"], math.sqrt(2 / 9))
    assert (one["presentation"], one["counts"], one["hasMore"]) == ("scores", [], False)
    assert [each["name"] for each in several["dimensions"]] == ["valence", "arousal"]


async def test_nothing_answered_and_unable_to_determine_are_told_apart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S203] 沒有作答的標記結果; the reason of a bypass is told to nobody."""
    jia = await own_floor(client, account_db, ONE, SCORE)
    await _answered(
        jia,
        [stored(ONE), stored(SCORE, bypassed=True, reason="CANARY-REASON")],
        [_label("positive"), _score(score=3)],
        [],
    )

    response = await ask(jia.browser, jia.floor.ready.id)
    rows = [row["review"] for row in response.json()["data"]["items"]]

    nothing = {"lines": None, "bypassed": False, "tone": None}
    bypassed = {"lines": None, "bypassed": True, "tone": None}
    assert rows[0]["results"] == [{"outputType": ONE} | nothing, {"outputType": SCORE} | bypassed]
    assert rows[1]["results"][1] == {
        "outputType": SCORE,
        "lines": [["3"]],
        "bypassed": False,
        "tone": "within",
    }
    assert [each["lines"] for each in rows[2]["results"]] == [None, None]
    assert [each["mean"] for each in rows[0]["statistics"][1]["dimensions"]] == [3]
    assert "CANARY" not in response.text


async def test_a_long_text_has_forty_characters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S230] 很長的標記結果只寫四十個字元."""
    jia = await own_floor(client, account_db, "free_text", ONE)
    await _answered(
        jia,
        [stored("free_text", {"text": "字" * 40}), _label("positive")],
        [stored("free_text", {"text": "字" * 41}), _label("positive")],
    )

    reviews = await _reviews(jia)

    assert _lines(reviews) == [[["字" * 40]], [["字" * 40 + "…"]]]
    assert _lines(reviews, 1) == [[["positive"]]] * 2
    text = reviews[0]["statistics"][0]
    assert (text["presentation"], text["counts"], text["dimensions"]) == ("text", [], [])


async def test_words_and_relations_have_a_line_each(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """詞與關係一行一個 (1) to (5), and relations are counted by their name (A-5)."""
    words, links = "entity_recognition", "relation_identification"
    settings = {
        words: {"entities": [{"name": name, "color": "#10B981"} for name in ("ORG", "LOC", "T")]}
    }
    jia = await own_floor(client, account_db, words, links, settings=settings)
    parts = [letter * 15 for letter in "甲乙丙"], [letter * 17 for letter in "甲乙丙"]
    await _answered(
        jia,
        [
            stored(words, spans(("台積電", "ORG"), ("台北", "LOC"))),
            stored(links, triples(("阿司匹靈", "治療", "頭痛"), ("阿司匹靈", "治療", "發燒"))),
        ],
        *([stored(words, spans(*((each, "T") for each in some)))] for some in parts),
        [stored(links, triples(("雨", "造成", "淹水"), ("雨", "治療", "口渴")))],
    )

    reviews = await _reviews(jia)

    entities = _lines(reviews)
    assert entities[0] == [["台積電", "(ORG)"], ["台北", "(LOC)"]]
    assert entities[1] == [[parts[0][0], "(T)"], [parts[0][1], "(T)"], ["丙丙丙丙…"]]
    assert entities[2] == [[parts[1][0], "(T)"], [parts[1][1], "(T)…"]]
    assert _lines(reviews, 1)[0] == [
        ["阿司匹靈→", "頭痛", "(治療)"],
        ["阿司匹靈→", "發燒", "(治療)"],
    ]
    counted = reviews[0]["statistics"]
    assert counted[0]["counts"] == [
        {"name": "T", "count": 6},
        {"name": "ORG", "count": 1},
        {"name": "LOC", "count": 1},
    ]
    assert counted[1]["counts"] == [{"name": "治療", "count": 3}, {"name": "造成", "count": 1}]
    assert counted[1]["hasMore"] is False


def _kinds(count: int) -> dict[str, Any]:
    names = [f"kind {number:02}" for number in range(count)]
    nodes = [{"id": name, "name": name, "color": None, "children": []} for name in names]
    return {"label_options": nodes}


@pytest.mark.parametrize("count", [60, 10])
async def test_of_many_labels_ten_are_listed(
    client: httpx.AsyncClient, account_db: AsyncSession, count: int
) -> None:
    """標籤很多時只列十個: of two with the same number the settings' first."""
    settings = {MANY: _kinds(count)}
    jia = await own_floor(client, account_db, MANY, settings=settings)
    # The later a label the more often, six at a time: the tenth is one of six that are the same.
    given = [range(least, count) for least in range(0, count, 6)]
    await _answered(
        jia, *([stored(MANY, {"paths": [[f"kind {n:02}"] for n in some]})] for some in given)
    )

    [statistics] = (await _reviews(jia))[0]["statistics"]

    totals = {n: sum(n in some for some in given) for n in range(count)}
    expected = sorted(totals, key=lambda n: (-totals[n], n))
    assert statistics["counts"] == [
        {"name": f"kind {n:02}", "count": totals[n]} for n in expected[:10]
    ]
    assert statistics["hasMore"] is (count > 10)


async def test_the_most_frequent_type_comes_first_with_a_short_name(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """分布統計依次數排序 (2): 12 types, and the name of the first has 41 characters."""
    names = [f"T{number}" for number in range(11)] + ["名" * 41]
    settings = {"entity_recognition": {"entities": [{"name": n, "color": "#fff"} for n in names]}}
    jia = await own_floor(client, account_db, "entity_recognition", settings=settings)
    marks = [("x", name) for place, name in enumerate(names) for _ in range(place + 1)]
    await _answered(jia, [stored("entity_recognition", spans(*marks))])

    [statistics] = (await _reviews(jia))[0]["statistics"]

    assert statistics["counts"][0] == {"name": "名" * 40 + "…", "count": 12}
    assert [each["count"] for each in statistics["counts"]] == list(range(12, 2, -1))
    assert statistics["hasMore"] is True


async def test_a_tree_shows_the_whole_path(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leaf = {"id": "l", "name": "份量", "color": None, "children": []}
    tree = [{"id": "r", "name": "餐點", "color": None, "children": [leaf]}]
    jia = await own_floor(client, account_db, MANY, settings={MANY: {"label_options": tree}})
    await _answered(jia, [stored(MANY, {"paths": [["r", "l"], ["r"]]})])

    [review] = await _reviews(jia)

    assert review["results"][0]["lines"] == [["餐點 / 份量, 餐點"]]
    assert review["statistics"][0]["counts"] == [
        {"name": "餐點", "count": 1},
        {"name": "餐點 / 份量", "count": 1},
    ]


# --- 平台名單以外的輸出類型 ---------------------------------------------------------------

PROBES: dict[str, tuple[str, dict[str, Any], Any, Any]] = {
    "labels": (ONE, {"paths": [["positive"]]}, [["positive"]], [("positive", 3)]),
    "scores": (
        SCORE,
        {"scores": [{"dimension": "score", "value": 2}]},
        [["2"]],
        [],
    ),
    "spans": (
        "entity_recognition",
        spans(("Ann", "target")),
        [["Ann", "(target)"]],
        [("target", 3)],
    ),
    "relations": (
        "relation_identification",
        triples(("Ann", "met", "Bob")),
        [["Ann→", "Bob", "(met)"]],
        [("met", 3)],
    ),
    "text": ("free_text", {"text": "anything"}, [["anything"]], []),
}


@pytest.fixture
def probe(app: FastAPI, request: pytest.FixtureRequest) -> Iterator[str]:
    """Serve the shipped catalogs with ``probe_output`` in one form; return the form."""
    form: str = request.param
    with probe_outputs(app, {"probe_output": PROBES[form][0]}):
        yield form


@pytest.mark.parametrize("probe", list(PROBES), indirect=True)
async def test_an_output_type_nobody_wrote_code_for_is_shown_by_its_form(
    client: httpx.AsyncClient, account_db: AsyncSession, probe: str
) -> None:
    """平台名單以外的輸出類型也畫得出來 (Hard Rule 5)."""
    like, value, lines, counts = PROBES[probe]
    settings = {"probe_output": default_fragments(like)[like]}
    jia = await own_floor(client, account_db, "probe_output", settings=settings)
    await _answered(jia, *[[stored("probe_output", value)]] * 3)

    review = (await _reviews(jia))[0]

    [result], [statistics] = review["results"], review["statistics"]
    assert result["lines"] == lines
    assert result["tone"] == ("within" if probe == "scores" else None)
    assert statistics["presentation"] == probe
    assert [(each["name"], each["count"]) for each in statistics["counts"]] == counts
    assert [each["mean"] for each in statistics["dimensions"]] == ([2] if probe == "scores" else [])


# --- 存著的資料壞了 -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "broken",
    [
        {"outputs": [stored(ONE, {"paths": [["CANARY-GONE"]]})]},
        {"outputs": [stored(ONE, {"CANARY": 1})]},
        {"outputs": [stored(ONE, "CANARY")]},
        {"outputs": ["CANARY"]},
        {"CANARY": []},
    ],
    ids=["no such label", "no paths", "no object", "no output", "no outputs"],
)
async def test_a_broken_answer_is_a_fault_and_the_log_names_only_the_slot(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    broken: dict[str, Any],
) -> None:
    jia = await own_floor(client, account_db, ONE)
    [unit] = await _answered(jia, [_label("positive")])
    await account_db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == unit)
        .values(answer_payload=broken)
    )
    await account_db.commit()

    with caplog.at_level(logging.INFO):
        response = await ask(jia.browser, jia.floor.ready.id)

    body = assert_status(response, 500, "INTERNAL_ERROR")
    assert "CANARY" not in response.text + json.dumps(body)
    assert f"assignment={unit}" in caplog.text
    assert "CANARY" not in caplog.text
