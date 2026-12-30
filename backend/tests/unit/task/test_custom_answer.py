"""An answer the project leader writes himself (spec exception-pool "不合法的處置什麼都不寫";
final-exceptions E8, E11).

``tests/contracts/custom_answer_cases.json`` has the answers and what is wrong with each; the
browser runs the same list.
"""

import copy
import json
import time
from typing import Any

import pytest

from app.modules.task import custom_answer
from app.modules.task.answer_check import AnswerErrorCode
from app.modules.task.custom_answer import (
    Connectable,
    CustomAnswer,
    CustomErrorCode,
    check_custom_answer,
    ever_settled,
)
from app.modules.task.service.exception_problems import CUSTOM_PROBLEM_MESSAGES
from tests.unit.task.test_answer_check import CASES as SHARED
from tests.unit.task.test_answer_check import _item
from tests.unit.task.test_dispute_items import disputes_of, rules_of, stored
from tests.unit.task.test_final_answer_cases import BY_NAME, OWN, UNITS

ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
FOLLOWS = "a relation leaves with the entity it uses (04-02-S472 (1))"


def _wrong(case: dict[str, Any], task: str | None = None) -> list[tuple[str, str]]:
    sent = CustomAnswer(case["outputType"], case["value"], case["bypassed"])
    found = check_custom_answer(
        sent, rules_of(task or case["task"]), _item(SHARED["items"][case["item"]]), case["given"]
    )
    return sorted((each.field, each.code) for each in found)


@pytest.mark.parametrize("case", OWN, ids=lambda case: case["name"])
def test_every_answer_of_the_shared_list(case: dict[str, Any]) -> None:
    """Scenarios: 自訂答案只寫入合法答案; 控制項填不出來的都不收, the platform's half."""
    before = copy.deepcopy(case)

    found = _wrong(case)

    assert found == sorted((each["field"], each["code"]) for each in case["errors"])
    assert case == before
    assert "CANARY" not in repr(found)
    assert "CANARY" not in repr(CustomAnswer("free_text", {"text": "CANARY"}, False))


def test_no_other_output_type_is_looked_at() -> None:
    """Scenario: 自訂答案單獨檢查不看別的類型: that the task has others changes nothing."""
    alone = [case for case in OWN if case["task"] == "entities"]
    assert alone

    for case in alone:
        assert _wrong(case, "entities and relations") == _wrong(case)


def test_every_code_has_its_message() -> None:
    known = {*AnswerErrorCode.__value__.__args__, "place_required", "not_connectable"}

    assert set(CustomErrorCode.__value__.__args__) == {
        AnswerErrorCode,
        *CustomErrorCode.__value__.__args__[1:],
    }
    assert set(CUSTOM_PROBLEM_MESSAGES) == known


def _texts(marks: list[Any]) -> list[str]:
    return [each["text"] for each in marks]


A, B = "annotator", "reviewer"


@pytest.mark.parametrize(
    ("sides", "wanted"),
    [
        pytest.param([], ["左心耳", "淤滯"], id="nobody disputes them"),
        pytest.param([(0, A)], ["左心耳", "淤滯", "心房"], id="taken"),
        pytest.param([(0, B)], ["左心耳", "淤滯"], id="taken away"),
        pytest.param([(1, A)], ["左心耳", "淤滯"], id="a relation"),
        pytest.param([(0, B), (0, A)], ["左心耳", "淤滯", "心房"], id="once is enough"),
    ],
)
def test_what_was_settled_at_some_time(sides: list[Any], wanted: list[str]) -> None:
    """Scenario: 關係的兩端要是給過他的實體: one that is open was never given to him, nor one the
    reviewer took away."""
    unit = BY_NAME[FOLLOWS]
    own = {
        "kind": ENTITIES,
        "value": {"spans": [{"label": "place", "text": "位於", "start": 4, "end": 6}]},
        "bypassed": False,
        "bypass_reason": "",
    }
    given = ([stored(each) for each in unit["answer"]], disputes_of(unit))
    rules = rules_of(unit["task"])

    assert _texts(ever_settled(ENTITIES, *given, sides, [], rules)) == wanted
    assert _texts(ever_settled(ENTITIES, *given, sides, [own], rules)) == [*wanted, "位於"]
    relation = {"kind": RELATIONS, "value": {"triples": []}, "bypassed": False}
    assert _texts(ever_settled(ENTITIES, *given, sides, [relation], rules)) == wanted


def test_entities_that_are_one_item_were_never_settled_before_it_was() -> None:
    unit = UNITS["the reviewer could decide neither the entities nor the relations"]
    given = ([stored(each) for each in unit["answer"]], disputes_of(unit))
    rules = rules_of(unit["task"])

    assert ever_settled(ENTITIES, *given, [], [], rules) == []
    assert ever_settled(ENTITIES, *given, [(0, B)], [], rules) == []
    assert _texts(ever_settled(ENTITIES, *given, [(0, A)], [], rules)) == ["左心耳", "心房", "淤滯"]


def _span(at: int) -> dict[str, Any]:
    return {"label": "person", "text": "ab", "start": 3 * at, "end": 3 * at + 2}


def test_the_largest_answers_are_checked_at_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """Entities are put in order once, whatever the number of relations: 20,000 of each."""
    many, made = 20_000, []
    built = Connectable.__init__

    def counted(self: Connectable, entities: Any) -> None:
        made.append(1)
        built(self, entities)

    monkeypatch.setattr(custom_answer.Connectable, "__init__", counted)
    text = "ab " * many
    item = copy.deepcopy(SHARED["items"]["a text"])
    item["fields"][0]["text"] = text
    given = [_span(at) for at in range(many)]
    part = [{key: each[key] for key in ("text", "start", "end")} for each in given]
    triples = [
        {"subject": part[at], "relation": part[at], "object": part[-at - 1]} for at in range(many)
    ]
    sent = CustomAnswer(RELATIONS, {"triples": triples}, False)

    begun = time.perf_counter()
    found = check_custom_answer(sent, rules_of("entities and relations"), _item(item), given)

    assert (found, made) == ((), [1])
    assert time.perf_counter() - begun < 5
    assert json.dumps(found) == "[]"
