"""What is in dispute between an annotator and a reviewer (spec review-arbitration "爭議項每次由兩份
答案推導"; annotation-arbitration D3, D5).

``tests/contracts/final_answer_cases.json`` has the answers and the items; here is the platform's
half, which makes them. How many there are is held against ``review_outcome``, which counted them
when the review was sent.
"""

import copy
import random
from typing import Any

import pytest

from app.modules.task.answer_settings import AnswerRules
from app.modules.task.dispute_items import Disputes, DisputeSide, RelationUse, dispute_items
from tests.unit.task.test_answer_check import CASES as SHARED
from tests.unit.task.test_answer_check import _made_up, _rules
from tests.unit.task.test_final_answer_cases import BY_NAME, CASES, TASKS
from tests.unit.task.test_review_outcome import _outcome
from tests.unit.task.test_review_outcome_cases import CASES as REVIEWS

ENTITIES, RELATIONS, TAGS = "entity_recognition", "relation_identification", "sequence_tagging"
BOTH = ("subject", "object")


def rules_of(task: str) -> AnswerRules:
    """Return what the settings of a task of the shared lists ask of an answer."""
    return _rules(TASKS[task], _made_up())


def stored(answer: dict[str, Any]) -> dict[str, Any]:
    """Return an answer of the shared list as it is stored."""
    return {
        "kind": answer["outputType"],
        "value": answer["value"],
        "bypassed": answer["bypassed"],
        "bypass_reason": answer["bypassReason"],
    }


def reviewed(each: dict[str, Any]) -> dict[str, Any]:
    """Return a review of the shared list as it is stored."""
    return {
        "output_key": each["outputType"],
        "decision": each["decision"],
        "reason": each["reason"],
        "answer": stored(each),
    }


def disputes_of(case: dict[str, Any]) -> Disputes:
    """Return what is in dispute in a case of the shared list."""
    return dispute_items(
        [stored(each) for each in case["answer"]],
        [reviewed(each) for each in case["review"]],
        rules_of(case["task"]),
    )


def _uses(uses: tuple[RelationUse, ...]) -> list[dict[str, Any]]:
    return [{"index": use.index, "ends": list(use.ends)} for use in uses]


def _side(side: DisputeSide) -> dict[str, Any]:
    return {"kind": side.kind, "value": side.value, "relationUses": _uses(side.uses)}


def _told(disputes: Disputes) -> dict[str, Any]:
    """Return it in the form of the shared list."""
    return {
        "items": [
            {
                "outputType": item.output_type,
                "itemKey": item.item_key,
                "isWhole": item.is_whole,
                "annotator": _side(item.annotator),
                "reviewer": _side(item.reviewer),
                "reviewerDecision": item.decision,
                "reviewerReason": item.reason,
            }
            for item in disputes.items
        ],
        "agreedRelations": [
            {"outputType": output_type, "relationUses": _uses(uses)}
            for output_type, uses in disputes.agreed_relations.items()
        ],
    }


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_of_the_shared_list(case: dict[str, Any]) -> None:
    before = copy.deepcopy(case)

    disputes = disputes_of(case)

    assert _told(disputes) == case["arbitration"]
    assert case == before
    assert "CANARY" not in repr(disputes) and "person" not in repr(disputes)


@pytest.mark.parametrize("case", REVIEWS, ids=lambda case: case["name"])
def test_there_are_as_many_as_were_counted_when_the_review_was_sent(case: dict[str, Any]) -> None:
    outcome = _outcome(case)
    if case["result"] is None:
        return
    rules = _rules(SHARED["tasks"][case["task"]], _made_up())

    disputes = dispute_items(
        [stored(each) for each in case["annotator"]], outcome.payload["outputs"], rules
    )

    assert len(disputes.items) == outcome.dispute_count


def _out(kind: str, value: Any) -> dict[str, Any]:
    return {"outputType": kind, "value": value, "bypassed": False, "bypassReason": ""}


def _decided(answer: dict[str, Any], decision: str, reason: str = "") -> dict[str, Any]:
    return answer | {"decision": decision, "reason": reason}


def _case(task: str, answer: list[Any], review: list[Any]) -> dict[str, Any]:
    return {"task": task, "answer": answer, "review": review}


def _span(text: str, start: int, label: str = "person", **where: int) -> dict[str, Any]:
    return {"label": label, "text": text, "start": start, "end": start + len(text), **where}


def test_what_was_accepted_unchanged_is_no_dispute() -> None:
    """[04-02-S245] 一致的單位沒有爭議項."""
    case = copy.deepcopy(BY_NAME["three output types, one of them not in dispute"])
    case["review"] = [_decided(each, "accept") for each in case["answer"]]

    assert disputes_of(case) == Disputes((), {})


def test_only_what_was_changed_is_in_dispute() -> None:
    """[04-02-S247] 一致的審核員不進 B."""
    case = copy.deepcopy(BY_NAME["three output types, one of them not in dispute"])
    case["review"][2] = _decided(case["answer"][2], "accept")

    assert [item.output_type for item in disputes_of(case).items] == ["single_label"]


def test_another_type_of_an_entity_is_two_items() -> None:
    """[04-02-S248] 實體改型別拆兩項: the old one is gone and the new one is there."""
    items = disputes_of(BY_NAME["another type of an entity"]).items

    assert [(item.annotator.kind, item.reviewer.kind) for item in items] == [
        ("value", "absent"),
        ("absent", "value"),
    ]


@pytest.mark.parametrize(
    ("task", "kind", "label"),
    [
        pytest.param("entities", ENTITIES, "person", id="[04-02-S299] 配對任務跨段的爭議項不合併"),
        pytest.param("tagging", TAGS, "PER", id="[04-02-S303] 配對任務跨段的序列爭議項不合併"),
    ],
)
def test_the_same_place_in_the_other_text_is_another_item(task: str, kind: str, label: str) -> None:
    first, second = (_span("met", 4, label, segment=segment) for segment in (0, 1))
    review = _decided(_out(kind, {"spans": [second]}), "modify")

    items = disputes_of(_case(task, [_out(kind, {"spans": [first]})], [review])).items

    assert [(item.annotator.value, item.reviewer.value) for item in items] == [
        ({"spans": [first]}, None),
        (None, {"spans": [second]}),
    ]


@pytest.mark.parametrize("changed", [False, True], ids=["unchanged", "changed first"])
def test_what_cannot_be_decided_is_one_item(changed: bool) -> None:
    """[04-02-S369] 無法裁決時整個輸出類型一個爭議項, whatever he did before."""
    three = [_span("Ann", 0), _span("Bob", 8), _span("Rome", 20, "place")]
    his = [three[0], _span("Bob", 8, "place")] if changed else three
    review = _decided(_out(ENTITIES, {"spans": his}), "bypass", "too blurred")

    [item] = disputes_of(_case("entities", [_out(ENTITIES, {"spans": three})], [review])).items

    assert (item.item_key, item.is_whole, item.reason) == ("whole", True, "too blurred")
    assert item.annotator.value == {"spans": three}
    assert (item.reviewer.kind, item.reviewer.value) == ("undecidable", None)


def test_they_come_by_output_type_and_then_as_the_answers_differ() -> None:
    """What only the annotator has stands before what only the reviewer has."""
    case = BY_NAME["a relation across the two texts of a pair (04-02-S304 (1), (2))"]

    items = disputes_of(case).items

    assert [(item.output_type, item.annotator.kind) for item in items] == [
        (ENTITIES, "value"),
        (ENTITIES, "absent"),
        (RELATIONS, "value"),
        (RELATIONS, "absent"),
    ]
    turned = case | {"task": "relations and entities"}
    assert [item.output_type for item in disputes_of(turned).items] == [
        *[RELATIONS] * 2,
        *[ENTITIES] * 2,
    ]


def test_two_items_never_have_the_same_key() -> None:
    """Ten thousand made-up pairs of answers, with places, texts and types that look alike."""
    chance, rules = random.Random(1350), rules_of("entities and relations")  # noqa: S311 - made-up answers
    texts, kinds = ('a","b', "a", "[0", "null", "0", "1", " "), ("person", "place")

    def mark(**more: Any) -> dict[str, Any]:
        start = chance.randrange(3)
        placed = {"start": start, "end": start + 1 + chance.randrange(2)}
        where = chance.choice(({}, placed, placed | {"segment": chance.randrange(2)}))
        return {"text": chance.choice(texts), **where, **more}

    def relation() -> dict[str, Any]:
        kind = chance.choice(({}, {"type": "met"}, {"type": "null"}))
        return {"subject": mark(), "relation": mark(), "object": mark(), **kind}

    def answers() -> list[dict[str, Any]]:
        spans = [mark(label=chance.choice(kinds)) for _ in range(chance.randrange(1, 4))]
        triples = [relation() for _ in range(chance.randrange(1, 4))]
        return [_out(ENTITIES, {"spans": spans}), _out(RELATIONS, {"triples": triples})]

    for _ in range(10_000):
        mine, his = answers(), answers()
        found = dispute_items(
            [stored(each) for each in mine],
            [reviewed(_decided(each, "modify")) for each in his],
            rules,
        ).items
        by_key: dict[tuple[str, str], set[str]] = {}
        for item in found:
            assert len(item.item_key) > 2 and item.item_key != "whole"
            sides = by_key.setdefault((item.output_type, item.item_key), set())
            sides.add(repr((item.annotator.value, item.reviewer.value)))
        assert len(by_key) == len(found)


def test_a_relation_uses_an_entity_of_its_own_side_and_only_by_its_place() -> None:
    """Without a place, or where that side has no entity, an end uses none."""
    subject, placed, bare = (
        {"text": "Ann", "start": 0, "end": 3},
        {"text": "Bob", "start": 8, "end": 11},
        {"text": "Bob"},
    )
    word = {"text": "met", "start": 4, "end": 7}

    def relation(end: dict[str, Any]) -> dict[str, Any]:
        return {"subject": subject, "relation": word, "object": end}

    mine = [
        _out(ENTITIES, {"spans": [_span("Ann", 0)]}),
        _out(RELATIONS, {"triples": [relation(bare)]}),
    ]
    his = [
        _decided(_out(ENTITIES, {"spans": [_span("Ann", 0), _span("Bob", 8)]}), "modify"),
        _decided(_out(RELATIONS, {"triples": [relation(bare), relation(placed)]}), "modify"),
    ]

    disputes = disputes_of(_case("entities and relations", mine, his))

    assert disputes.agreed_relations == {RELATIONS: (RelationUse(0, ("subject",)),)}
    assert [item.reviewer.uses for item in disputes.items] == [(), (RelationUse(0, BOTH),)]
    alone = _case("relations", mine[1:], his[1:])
    assert disputes_of(alone).agreed_relations == {}
