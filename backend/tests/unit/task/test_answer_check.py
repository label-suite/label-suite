"""Unit tests of an answer compared with the settings and the item (annotation-submission D7).

``tests/contracts/answer_check_cases.json`` has the answers and what is wrong with each, and the
browser's check is held to the same list. The settings of a case go through ``workspace_outputs``
as those of a real task do.
"""

import copy
import json
import time
from pathlib import Path
from typing import Any, get_args

import pytest

from app.modules.task.answer_check import (
    AnsweredItem,
    AnswerError,
    AnswerErrorCode,
    CheckedAnswer,
    SentOutput,
    answered_item,
    check_answer,
)
from app.modules.task.answer_settings import AnswerRules, answer_rules, published_rules
from app.modules.task.answer_values import AnswerProblemCode
from app.modules.task.item_fields import ItemField
from app.modules.task.item_turns import ItemTurn
from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    OUTPUT_SETTINGS_FILE,
    OutputSettingsCatalog,
)
from app.modules.task.output_types import CATALOG_FILE, OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import WorkspaceCatalog, workspace_outputs
from tests.support.output_entries import ANSWER_FORMATS

CASES: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "answer_check_cases.json").read_text("utf-8")
)
PREFILLS: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "dialogue_prefill_cases.json").read_text("utf-8")
)
SHIPPED = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
MANY = 100_000


def _rules(task: dict[str, Any], catalog: WorkspaceCatalog = SHIPPED) -> AnswerRules:
    config = StoredSettings.from_payload(
        name="Task",
        sampling_value=1,
        payload={"outputs": task["outputs"], "output_configs": task["settings"]},
        agreement_overrides={},
        reset_setting_keys=(),
    )
    outputs = workspace_outputs(config, catalog).outputs
    return answer_rules(outputs, catalog.types, catalog.settings)


def _item(item: dict[str, Any]) -> AnsweredItem:
    fields = [
        ItemField(
            each["name"],
            each["role"],
            each["format"],
            each["text"],
            None
            if each["turns"] is None
            else tuple(
                ItemTurn(turn["text"], turn["speaker"], turn["number"], turn["replyTo"])
                for turn in each["turns"]
            ),
        )
        for each in item["fields"]
    ]
    is_pair = sum(each.role == "input" for each in fields) > 1
    return answered_item(fields, is_pair=is_pair)


def _sent(outputs: list[dict[str, Any]]) -> list[SentOutput]:
    return [
        SentOutput(each["outputType"], each["value"], each["bypassed"], each["bypassReason"])
        for each in outputs
    ]


def _stored(outputs: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "outputs": [
            {
                "kind": each["outputType"],
                "value": each["value"],
                "bypassed": each["bypassed"],
                "bypass_reason": each["bypassReason"],
            }
            for each in outputs
        ]
    }


def _faults(checked: CheckedAnswer) -> list[tuple[str, str]]:
    return sorted((error.field, error.code) for error in checked.errors)


@pytest.mark.parametrize("action", ["draft", "submission"])
@pytest.mark.parametrize("case", [pytest.param(each, id=each["name"]) for each in CASES["cases"]])
def test_every_answer_of_the_shared_list(case: dict[str, Any], action: str) -> None:
    """Scenarios: 對照設定與題目; 對照對話串的每一則; 對話串收得下的作答; 繞過畫面在原始內容上
    標記; 沒有物件的清單可以在原文上圈選, and those the names of the cases tell."""
    before = copy.deepcopy(case["outputs"])

    rules = _rules(CASES["tasks"][case["task"]], _made_up())
    checked = check_answer(
        _sent(case["outputs"]), rules, _item(CASES["items"][case["item"]]), draft=action == "draft"
    )

    assert _faults(checked) == sorted((e["field"], e["code"]) for e in case["errors"][action])
    assert case["outputs"] == before
    if not checked.errors:
        assert checked.payload == _stored(case.get("stored", case["outputs"]))


@pytest.mark.parametrize(
    "case", [pytest.param(each, id=each["name"]) for each in PREFILLS["cases"]]
)
def test_what_the_page_makes_of_a_prefill_can_be_stored(case: dict[str, Any]) -> None:
    """Scenario: 恰好出現一次就定位, as far as the platform goes: it takes what the page found."""
    task = CASES["tasks"][case["task"]]
    [output_type] = task["outputs"]
    sent = [SentOutput(output_type, case["answer"], False, "")]

    checked = check_answer(sent, _rules(task), _item(PREFILLS["items"][case["item"]]), draft=True)

    assert checked.errors == ()


def _snake(name: str) -> str:
    return "".join(f"_{letter.lower()}" if letter.isupper() else letter for letter in name)


def _made_up() -> WorkspaceCatalog:
    """Return the shipped catalog with the made-up output types of the shared list."""
    types = json.loads(CATALOG_FILE.read_text("utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text("utf-8"))
    by_kind = {
        field["kind"]: field for each in settings["outputTypes"] for field in each["fields"]
    } | {field["kind"]: field for field in settings["commonFields"]}
    for number, (key, made) in enumerate(CASES["madeUpTypes"].items()):
        rules = {_snake(name): value for name, value in made["answerRules"].items()}
        selection = rules.pop("selection_setting")
        [entry] = [copy.deepcopy(each) for each in types if each["key"] == made["like"]]
        taken = ANSWER_FORMATS[entry["presentation"]].keys()
        assert {name for name, value in rules.items() if value} <= taken
        types.append(entry | {"key": key, "answer_rules": {name: rules[name] for name in taken}})
        [declared] = [
            copy.deepcopy(each) for each in settings["outputTypes"] if each["key"] == made["like"]
        ]
        declared["prefill"] |= {"seeds": None, "selectionLimit": selection}
        fields = [
            copy.deepcopy(by_kind[field["kind"]]) | {"key": field["key"]}
            for field in made["fields"]
        ]
        more = {"key": key, "fields": fields, "template": None, "previewOrder": 900 + number}
        settings["outputTypes"].append(declared | more)
    known = OutputTypeCatalog.from_entries(types)
    return WorkspaceCatalog(known, OutputSettingsCatalog.from_data(settings, known))


@pytest.mark.parametrize("action", ["draft", "submission"])
@pytest.mark.parametrize(
    "case", [pytest.param(each, id=each["name"]) for each in CASES["madeUpCases"]]
)
def test_only_the_registered_one_of_two_fields_of_a_kind_counts(
    case: dict[str, Any], action: str
) -> None:
    rules = _rules(CASES["tasks"][case["task"]], _made_up())

    checked = check_answer(
        _sent(case["outputs"]), rules, _item(CASES["items"][case["item"]]), draft=action == "draft"
    )

    assert _faults(checked) == sorted((e["field"], e["code"]) for e in case["errors"][action])
    assert "CANARY-" not in repr(checked)


def test_the_browser_is_given_what_the_check_uses() -> None:
    """The made-up types are written as the workspace's frame gives them."""
    catalog = _made_up()

    told = {
        key: published_rules(catalog.settings.declaration(key), catalog.types.answer_format(key))
        for key in CASES["madeUpTypes"]
    }

    assert told == {
        key: {_snake(name): value for name, value in made["answerRules"].items()}
        for key, made in CASES["madeUpTypes"].items()
    }


def test_nothing_of_an_answer_is_in_an_error_or_its_text() -> None:
    """Also not when the whole result ends up in a log."""
    seen = 0
    for case in CASES["cases"]:
        for draft in (True, False):
            rules = _rules(CASES["tasks"][case["task"]], _made_up())
            item = _item(CASES["items"][case["item"]])
            checked = check_answer(_sent(case["outputs"]), rules, item, draft=draft)
            seen += len(checked.errors)
            assert "CANARY-" not in repr(checked)
            assert "CANARY-" not in repr(_sent(case["outputs"]))

    assert "CANARY-" in json.dumps(CASES["cases"])
    assert seen > 0


def test_the_shared_list_covers_every_code_and_every_output_type() -> None:
    told = {
        error["code"]
        for case in CASES["cases"]
        for each in case["errors"].values()
        for error in each
    }
    complete = {
        output["outputType"]
        for case in CASES["cases"]
        if not case["errors"]["submission"]
        for output in case["outputs"]
        if not output["bypassed"] and output["outputType"] not in CASES["madeUpTypes"]
    }

    assert told == set(get_args(AnswerErrorCode.__value__))
    assert told >= set(get_args(AnswerProblemCode.__value__))
    assert complete == set(OUTPUT_TYPE_CATALOG.keys())


def _invented() -> tuple[WorkspaceCatalog, dict[str, Any]]:
    """Return a catalog with two output types nobody knows, one of which follows the other."""
    names = {"entity_recognition": "invented_marks", "relation_identification": "invented_links"}
    types = json.loads(CATALOG_FILE.read_text("utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text("utf-8"))
    for listed in (types, settings["outputTypes"]):
        for entry in [each for each in listed if each["key"] in names]:
            copied = copy.deepcopy(entry) | {"key": names[entry["key"]]}
            if copied.get("entitySource"):
                copied["entitySource"]["outputType"] = names["entity_recognition"]
            if "previewOrder" in copied:
                copied["previewOrder"] += 1
            listed.append(copied)
    known = OutputTypeCatalog.from_entries(types)
    catalog = WorkspaceCatalog(known, OutputSettingsCatalog.from_data(settings, known))
    task = CASES["tasks"]["entities and relations"]
    return catalog, {
        "outputs": [names[key] for key in task["outputs"]],
        "settings": {names[key]: value for key, value in task["settings"].items()},
    }


def test_an_output_type_nobody_knows_is_judged_by_what_it_registers() -> None:
    """Scenario: 虛構的輸出類型走完全程, as far as the check goes."""
    catalog, task = _invented()
    marks, links = task["outputs"]
    item = _item(CASES["items"]["a text"])
    begun = [
        SentOutput(marks, {"spans": [{"label": "other", "text": "Ann"}]}, False, ""),
        SentOutput(links, None, False, ""),
    ]
    bypassed = [SentOutput(marks, None, True, "None here"), begun[1]]

    wrong = check_answer(begun, _rules(task, catalog), item, draft=False)
    linked = check_answer(bypassed, _rules(task, catalog), item, draft=False)

    assert _faults(wrong) == [
        ("outputs.0.value.spans.0", "unknown_option"),
        ("outputs.1", "required"),
    ]
    assert linked.errors == ()
    assert linked.payload is not None
    assert linked.payload["outputs"][1] == {
        "kind": links,
        "value": None,
        "bypassed": True,
        "bypass_reason": "None here",
    }


def test_what_is_no_label_in_old_settings_is_left_out() -> None:
    """A task opens with one usable label, whatever else an old version holds."""
    task = copy.deepcopy(CASES["tasks"]["a tree, any number"])
    tree = task["settings"]["multi_label"]["label_options"]
    tree[0]["children"] += [None, {"name": "no id"}, {"id": "bare"}]
    tree.append("text")
    sent = [
        SentOutput("multi_label", {"paths": [["emotion", "bare"], ["emotion", "joy"]]}, False, "")
    ]

    checked = check_answer(sent, _rules(task), _item(CASES["items"]["a text"]), draft=False)

    assert checked.errors == ()


def _marks(places: list[tuple[int, int]], text: str) -> list[dict[str, Any]]:
    value = [
        {"label": "PER", "text": text[start:end], "start": start, "end": end}
        for start, end in places
    ]
    return [
        {
            "outputType": "sequence_tagging",
            "value": {"spans": value},
            "bypassed": False,
            "bypassReason": "",
        }
    ]


@pytest.mark.parametrize("order", [1, -1], ids=["in order", "backwards"])
def test_a_hundred_thousand_spans_are_not_compared_with_each_other(order: int) -> None:
    """Comparing each with each would take hours, so the limit does not depend on the machine."""
    text = "ab" * MANY
    apart = [(2 * index, 2 * index + 1) for index in range(MANY)][::order]
    rules = _rules(CASES["tasks"]["tagging"])
    item = AnsweredItem((text,), "text", is_pair=False)

    started = time.perf_counter()
    checked = check_answer(_sent(_marks(apart, text)), rules, item, draft=False)
    one_more = check_answer(_sent(_marks([*apart, (0, len(text))], text)), rules, item, draft=False)
    took = time.perf_counter() - started

    assert checked.errors == ()
    # It begins with the first and reaches over all others, so only the first one stays.
    assert len(one_more.errors) == MANY
    assert {error.code for error in one_more.errors} == {"overlap"}
    assert took < 30


def test_ten_thousand_marks_of_a_long_dialogue_are_looked_at_one_by_one() -> None:
    """Each turn has a mark at the same place, so only the turn keeps them apart."""
    turns = [ItemTurn(f"{at:05} words", None, str(at), None) for at in range(1, 10_001)]
    field = ItemField("talk", "input", "turns", "", tuple(turns))
    item = answered_item([field], is_pair=False)
    spans = [
        {"label": "PER", "text": f"{at:05}", "start": 0, "end": 5, "utterance": at}
        for at in range(10_000, 0, -1)
    ]
    sent = [SentOutput("sequence_tagging", {"spans": spans}, False, "")]
    rules = _rules(CASES["tasks"]["tagging"])

    started = time.perf_counter()
    checked = check_answer(sent, rules, item, draft=False)
    took = time.perf_counter() - started

    assert checked.errors == ()
    assert took < 5


def test_a_reference_is_never_answered() -> None:
    fields = [
        ItemField("ref", "evidence", "json", "[]"),
        ItemField("text", "input", "text", "Ann"),
    ]

    assert answered_item(fields, is_pair=False) == AnsweredItem(("Ann",), "text", is_pair=False)


def test_more_outputs_than_there_are_types_are_refused_at_once() -> None:
    rules = _rules(CASES["tasks"]["one label"])
    sent = [SentOutput(f"x{index}", None, False, "") for index in range(MANY)]

    started = time.perf_counter()
    checked = check_answer(sent, rules, _item(CASES["items"]["a text"]), draft=True)
    took = time.perf_counter() - started

    assert AnswerError("outputs.0.outputType", "invalid_shape") in checked.errors
    assert len(checked.errors) <= len(OUTPUT_TYPE_CATALOG.keys()) + 2
    assert took < 5
