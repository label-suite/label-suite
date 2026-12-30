"""The answer a ruling ends with, and which choices do not fit together (spec final-answer;
annotation-arbitration D5).

``tests/contracts/final_answer_cases.json`` has the rulings and what is expected; the browser runs
the same list, with what the platform gives it. The platform starts from the two answers.
"""

import copy
import random
from collections.abc import Mapping, Sequence
from itertools import product
from typing import Any

import pytest

from app.modules.task.answer_check import overlaps
from app.modules.task.answer_diff import compare
from app.modules.task.dispute_items import Disputes, dispute_items
from app.modules.task.final_answer import (
    FinalAnswer,
    ItemChoice,
    Resolved,
    final_answer,
    misfits,
    ruled_answer,
    settled_entities,
)
from tests.unit.task.test_answer_check import _invented, _rules
from tests.unit.task.test_dispute_items import _told, disputes_of, reviewed, rules_of, stored
from tests.unit.task.test_final_answer_cases import BY_NAME, CASES, RESOLUTIONS, UNITS

ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
A, B, NEITHER = "annotator", "reviewer", "neither"
PICKED = [
    pytest.param(case, picked, id=f"{case['name']}: {picked['choices']}")
    for case in CASES
    for picked in case["selections"]
]


def _answers(case: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [stored(each) for each in case["answer"]]


def _final(case: Mapping[str, Any], choices: Sequence[ItemChoice]) -> FinalAnswer:
    disputes = disputes_of(dict(case))
    return final_answer(_answers(case), disputes, choices, rules_of(case["task"]))


def _errors(case: Mapping[str, Any], choices: Sequence[ItemChoice]) -> list[tuple[int, str]]:
    found = misfits(_answers(case), disputes_of(dict(case)), choices, rules_of(case["task"]))
    return [(each.item, each.code) for each in found]


def _value(final: FinalAnswer, kind: str) -> Any:
    assert final.outputs is not None
    [output] = [each for each in final.outputs if each["kind"] == kind]
    return None if output["bypassed"] else output["value"]


@pytest.mark.parametrize(("case", "picked"), PICKED)
def test_every_ruling_of_the_shared_list(case: dict[str, Any], picked: dict[str, Any]) -> None:
    """Scenarios: 每一種形狀都組得出來; 兩邊跑同一份最後答案的案例, the platform's half."""
    before = copy.deepcopy(case)

    final = _final(case, picked["choices"])
    errors = _errors(case, picked["choices"])

    assert errors == [(each["item"], each["code"]) for each in picked["errors"]]
    if not errors:
        wanted = picked["final"] and [stored(each) for each in picked["final"]]
        assert (None if final.outputs is None else list(final.outputs)) == wanted
    assert [
        {"outputType": each.output_type, "relation": {"triples": [each.relation]}}
        for each in final.left_out
    ] == picked["leaving"]
    assert [
        {"outputType": kind, "source": source} for kind, source in final.undecidable_with
    ] == picked["undecidableWith"]
    assert case == before
    assert "CANARY" not in repr(final)


SPLIT = "a relation across the two texts of a pair (04-02-S304 (1), (2))"
LOOSE = "ends without a place and without an entity stay (04-02-S304 (3))"


def test_a_relation_across_a_pair_leaves_with_the_entity_it_uses() -> None:
    """[04-02-S304] 配對任務跨段的三元組爭議項不合併: (1) two items, (2) only the one whose end
    is in the first text leaves, (3) an end without a place and one without an entity there stay."""
    items = [each for each in disputes_of(BY_NAME[SPLIT]).items if each.output_type == RELATIONS]
    assert [(each.annotator.kind, each.reviewer.kind) for each in items] == [
        ("value", "absent"),
        ("absent", "value"),
    ]

    for name, stay in ((SPLIT, 1), (LOOSE, 3)):
        final = _final(BY_NAME[name], (B, B, A, B))
        left = [relation["object"]["segment"] for _, relation in _left_out(final)]
        kept = _value(final, RELATIONS)["triples"]
        assert (left, len(kept)) == ([0], stay)
        assert kept[-1]["object"]["segment"] == 1


def _left_out(final: FinalAnswer) -> list[tuple[str, Mapping[str, Any]]]:
    return [(each.output_type, each.relation) for each in final.left_out]


FOLLOWS = "a relation leaves with the entity it uses (04-02-S472 (1))"
UNDECIDED = "relations nobody disputes follow entities that could not be decided (04-02-S472 (2))"


def test_a_relation_follows_its_entities() -> None:
    """Scenario: 關係跟著實體不列入, both, and nothing leaves with an entity that is still open."""
    one, whole = _final(BY_NAME[FOLLOWS], (B, A)), _final(BY_NAME[UNDECIDED], (B,))

    assert [r["object"]["text"] for _, r in _left_out(one)] == ["心房"]
    assert [each["text"] for each in _value(one, ENTITIES)["spans"]] == ["左心耳", "淤滯"]
    assert whole.outputs is not None
    assert all(each["bypassed"] for each in whole.outputs)
    assert whole.undecidable_with == ((RELATIONS, ENTITIES),)
    for name, choices in ((FOLLOWS, (NEITHER, A)), (UNDECIDED, (NEITHER,)), (UNDECIDED, (None,))):
        still_open = _final(BY_NAME[name], choices)
        assert (still_open.outputs, still_open.left_out) == (None, ())


@pytest.mark.parametrize(
    ("name", "left", "stay"),
    [
        pytest.param(
            "a relation of the reviewer {} an entity he marked before he could not decide",
            1,
            1,
            id="無法裁決之前加的實體也算用到",
        ),
        pytest.param(
            "one of two relations of a whole output type, {} the entity it uses",
            1,
            1,
            id="整個類型一項裡只有一筆關係不列入",
        ),
    ],
)
def test_what_he_marked_before_he_could_not_decide_counts(name: str, left: int, stay: int) -> None:
    """Two units whose answers of the annotator are the same end in another way."""
    with_it, without = (_final(BY_NAME[name.format(each)], (A, B)) for each in ("with", "without"))

    assert (len(with_it.left_out), len(_value(with_it, RELATIONS)["triples"])) == (left, stay)
    assert (len(without.left_out), len(_value(without, RELATIONS)["triples"])) == (0, left + stay)


def test_without_any_relation_left_the_answer_is_empty_and_not_undecidable() -> None:
    """Scenario: 關係全部不見也定稿."""
    final = _final(BY_NAME["the only relation leaves and nothing is left"], (B,))

    assert _value(final, RELATIONS) == {"triples": []}


def test_an_entity_of_another_type_at_the_same_place_is_still_there() -> None:
    """Scenario: 換了類型的實體算還在."""
    final = _final(BY_NAME["an entity of another type is still there"], (B, B))

    assert (final.left_out, len(_value(final, RELATIONS)["triples"])) == ((), 1)


def test_the_items_that_do_not_fit_are_named() -> None:
    """Scenario: 指得出是哪幾項: three that overlap, where it is allowed, in another text, and one
    label too many."""
    three = BY_NAME["three that overlap and one that does not"]
    labels = BY_NAME["one of two labels for another, two at most"]

    assert _errors(three, (A, B, B, B)) == [(0, "overlap"), (1, "overlap"), (2, "overlap")]
    for name in (
        "an entity that became longer where they may overlap",
        "the same range in the other text of a pair",
    ):
        assert _errors(BY_NAME[name], (A, B)) == []
    assert _errors(labels, (A, B)) == [(0, "too_many"), (1, "too_many")]


def test_every_range_that_overlaps_is_named_whatever_stands_between() -> None:
    """Told by comparing each one with every other, for a thousand made-up lists."""
    chance = random.Random(1350)  # noqa: S311 - made-up ranges
    for _ in range(1_000):
        ranges = []
        for index in range(chance.randrange(1, 9)):
            start = chance.randrange(12)
            end = start + 1 + chance.randrange(6)
            ranges.append((chance.randrange(2), start, index, end))
        wanted = {
            one[2]
            for one in ranges
            for other in ranges
            if one is not other and one[0] == other[0] and one[1] < other[3] and other[1] < one[3]
        }

        assert {index for pair in overlaps(ranges) for index in pair} == wanted


def test_only_what_was_chosen_is_looked_at() -> None:
    """Scenario: 有兩者皆非時只查選了的."""
    case = BY_NAME["an entity that became longer"]

    assert _errors(case, (NEITHER, B)) == _errors(case, (A, A)) == _errors(case, (B, B)) == []
    assert _errors(case, (A, B)) != []


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_everything_of_one_side_is_the_answer_of_that_side(case: dict[str, Any]) -> None:
    """Scenario: 每一種形狀都組得出來, the last sentence: before relations follow their entities,
    and what could not be decided is no answer."""
    rules, disputes = rules_of(case["task"]), disputes_of(case)
    for choice, answers in ((A, case["answer"]), (B, case["review"])):
        choices = [choice] * len(disputes.items)
        taken = ruled_answer(_answers(case), disputes, choices, rules)
        assert _errors(case, choices) == []
        for output, answer in zip(taken, answers, strict=True):
            if choice == B and answer["decision"] == "bypass":
                assert output["bypassed"]
            else:
                assert compare(output, stored(answer), rules.outputs[output["kind"]].answer).same
    assert _final(case, [A] * len(disputes.items)).left_out == ()


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_mix_that_fits_can_be_stored(case: dict[str, Any]) -> None:
    """Whatever is chosen, what a ruling leaves so far is a whole answer and changes nothing that
    was not chosen."""
    rules, disputes = rules_of(case["task"]), disputes_of(case)
    kinds = list(rules.outputs)
    for choices in product((A, B, NEITHER), repeat=len(disputes.items)):
        so_far = ruled_answer(_answers(case), disputes, choices, rules)
        final = _final(case, choices)

        assert [each["kind"] for each in so_far] == kinds
        assert (final.outputs is None) is (NEITHER in choices)
        taken = {
            item.output_type
            for item, choice in zip(disputes.items, choices, strict=True)
            if choice == B
        }
        for output, answer in zip(so_far, _answers(case), strict=True):
            if output["kind"] not in taken:
                assert output == answer


def test_what_it_rests_on_is_said_once_each() -> None:
    case = BY_NAME["three output types, one of them not in dispute"]

    assert _final(case, (B, B, B)).basis == ("arbitration_reviewer",)
    assert _final(case, (B, A, A)).basis == ("arbitration_annotator", "arbitration_reviewer")


def test_an_output_type_nobody_ships_ends_like_any_other() -> None:
    """Scenario: 虛構的輸出類型不必改程式, the rules' part: by what it registers alone."""
    catalog, task = _invented()
    known = copy.deepcopy(BY_NAME[FOLLOWS])
    names = dict(zip((ENTITIES, RELATIONS), task["outputs"], strict=True))
    rules = _rules(task, catalog)
    for each in (*known["answer"], *known["review"]):
        each["outputType"] = names[each["outputType"]]
    answers = [stored(each) for each in known["answer"]]

    disputes: Disputes = dispute_items(answers, [reviewed(e) for e in known["review"]], rules)
    final = final_answer(answers, disputes, (B, A), rules)

    assert misfits(answers, disputes, (B, A), rules) == ()
    assert [each.output_type for each in disputes.items] == task["outputs"]
    assert [each.output_type for each in final.left_out] == [task["outputs"][1]]


# --- what the project leader makes of an item nobody took a side of (final-exceptions E2) ------


def _resolved(each: Mapping[str, Any]) -> Resolved:
    """Return what the leader decided in a case; whatever he did not is a ruling."""
    items = {at for at, how in enumerate(each["choices"]) if how in ("exclude", "custom")}
    customs = {
        one["outputType"]: stored({**one, "bypassReason": ""}) for one in each.get("custom", ())
    }
    return Resolved(frozenset(items), customs)


def _settled(each: Mapping[str, Any]) -> FinalAnswer:
    unit = UNITS[each["of"]]
    return final_answer(
        _answers(unit), disputes_of(unit), each["choices"], rules_of(unit["task"]), _resolved(each)
    )


@pytest.mark.parametrize("each", RESOLUTIONS, ids=lambda each: each["name"])
def test_every_resolution_of_the_shared_list(each: dict[str, Any]) -> None:
    """Scenarios: 收尾之後每一種形狀都組得出來; 有一項排除時其餘收尾後仍會定稿, what it ends with;
    [04-02-S356], [04-02-S372] are in the names."""
    unit, before = UNITS[each["of"]], copy.deepcopy(UNITS[each["of"]])
    rules, disputes = rules_of(unit["task"]), disputes_of(unit)

    final = _settled(each)
    found = misfits(_answers(unit), disputes, each["choices"], rules, _resolved(each))

    assert [(one.item, one.code) for one in found] == [
        (one["item"], one["code"]) for one in each["errors"]
    ]
    if not each["errors"]:
        wanted = each["final"] and [stored(one) for one in each["final"]]
        assert (None if final.outputs is None else list(final.outputs)) == wanted
    assert [
        {"outputType": one.output_type, "relation": {"triples": [one.relation]}}
        for one in final.left_out
    ] == each["leaving"]
    assert [
        {"outputType": kind, "source": source} for kind, source in final.undecidable_with
    ] == each["undecidableWith"]
    assert [{"outputType": o.output_type, "item": o.item} for o in final.excluded] == (
        each["excluded"]
    )
    assert unit == before


@pytest.mark.parametrize("unit", UNITS.values(), ids=UNITS)
def test_every_unit_of_the_shared_list_is_disputed_as_it_says(unit: dict[str, Any]) -> None:
    assert _told(disputes_of(unit)) == unit["arbitration"]


def test_leaving_out_goes_before_undecidable() -> None:
    """[04-02-S372] (2), (3): what was left out as a whole has no answer; the relations that were
    left out keep that, and without any entity the others leave and are not undecidable."""
    by_name = {each["name"]: _settled(each) for each in RESOLUTIONS}
    kept = by_name[
        "relations left out stay left out when the entities are undecidable (04-02-S372 (2))"
    ]
    gone = by_name["entities left out as a whole take every relation with them (04-02-S372 (3))"]

    assert kept.outputs is not None and gone.outputs is not None
    assert [(o["value"], o["bypassed"]) for o in kept.outputs] == [(None, True), (None, False)]
    assert kept.undecidable_with == ()
    assert [(o["value"], o["bypassed"]) for o in gone.outputs] == [
        (None, False),
        ({"triples": []}, False),
    ]


def test_what_is_stored_names_what_was_left_out_and_the_rest_only_then() -> None:
    """Without a resolution the stored answer is what it was before there were any."""
    ruled = _final(BY_NAME[FOLLOWS], (B, A))
    left_out = _settled(next(e for e in RESOLUTIONS if e["name"] == "a tag of both sides left out"))

    assert set(ruled.payload) == {"outputs", "left_out", "undecidable_with", "basis"}
    assert ruled.basis == ("arbitration_annotator", "arbitration_reviewer")
    assert [(e["only_reviewer"], bool(e["item"])) for e in left_out.payload["excluded"]] == [
        (False, True),
        (True, True),
    ]
    assert left_out.basis == ()


@pytest.mark.parametrize(
    ("choices", "items", "basis"),
    [
        ((A, B), {1}, ("arbitration_annotator", "exception_reviewer")),
        ((A, B), {0, 1}, ("exception_annotator", "exception_reviewer")),
        ((A, "exclude"), {1}, ("arbitration_annotator",)),
        (("custom", "custom"), {0, 1}, ("exception_custom",)),
    ],
)
def test_who_decided_what_is_told(
    choices: Sequence[ItemChoice], items: set[int], basis: tuple[str, ...]
) -> None:
    """Scenario: 收尾的定稿卡寫出依據: a ruling the leader took the place of is none any more."""
    unit = BY_NAME["a tag that became longer"]
    customs = {"sequence_tagging": _answers(unit)[0]} if "custom" in choices else {}

    final = final_answer(
        *(_answers(unit), disputes_of(unit), choices, rules_of(unit["task"])),
        Resolved(frozenset(items), customs),
    )

    assert final.basis == basis


@pytest.mark.parametrize(
    ("choices", "wanted"),
    [
        ((A, A), ["左心耳", "心房", "淤滯"]),
        ((B, A), ["左心耳", "淤滯"]),
        (("exclude", A), ["左心耳", "淤滯"]),
        ((NEITHER, A), ["左心耳", "淤滯"]),
        ((None, A), ["左心耳", "淤滯"]),
    ],
)
def test_the_entities_to_choose_from_are_the_settled_ones(
    choices: Sequence[ItemChoice], wanted: list[str]
) -> None:
    """Scenario: 自訂的關係看給他選的實體, what he is given: none that is open or gone."""
    unit = BY_NAME[FOLLOWS]

    found = settled_entities(
        RELATIONS, _answers(unit), disputes_of(unit), choices, rules_of(unit["task"])
    )

    assert found is not None
    assert [each["text"] for each in found] == wanted


@pytest.mark.parametrize("choice", [NEITHER, B, "exclude", "custom"])
def test_entities_that_are_one_item_give_nothing_to_choose(choice: ItemChoice) -> None:
    unit = BY_NAME[UNDECIDED]
    undecidable = {"kind": ENTITIES, "value": None, "bypassed": True, "bypass_reason": ""}
    resolved = Resolved(frozenset({0}), {ENTITIES: undecidable} if choice == "custom" else {})
    given = (_answers(unit), disputes_of(unit), [choice], rules_of(unit["task"]), resolved)

    assert settled_entities(RELATIONS, *given) == ()
    assert settled_entities(ENTITIES, *given) is None


def test_a_task_of_relations_alone_has_no_entities_of_its_own() -> None:
    unit = BY_NAME["relations of a task without entities use none"]

    assert (
        settled_entities(
            RELATIONS, _answers(unit), disputes_of(unit), (A, A), rules_of(unit["task"])
        )
        is None
    )
