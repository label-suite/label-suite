"""The shared list of what two answers differ in is sound itself (annotation-review-unit D5; spec
answer-diff "平台與瀏覽器的結果相同").

Both sides trust ``tests/contracts/answer_diff_cases.json``, so a case with an answer nobody can
send, or a shape nobody wrote a case for, would prove nothing.
"""

import json
from pathlib import Path
from typing import Any, get_args

import pytest

from app.modules.task.answer_formats import AnswerFormat, Presentation
from app.modules.task.answer_values import check_answer_payload
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "answer_diff_cases.json").read_text("utf-8")
)["cases"]
SHIPPED = {key: OUTPUT_TYPE_CATALOG.answer_format(key) for key in OUTPUT_TYPE_CATALOG.keys()}


def shapes_of(cases: list[dict[str, Any]]) -> set[tuple[str, str]]:
    """Return every shape with the kind of source it is compared in."""
    return {(case["format"]["presentation"], case["source"]) for case in cases}


def _has_no_place(value: dict[str, Any] | None) -> bool:
    """Return whether a mark of the answer has no position."""
    spans = (value or {}).get("spans", [])
    ends = [each[end] for each in (value or {}).get("triples", []) for end in ("subject", "object")]
    return any("start" not in mark for mark in (*spans, *ends))


def _missing(cases: list[dict[str, Any]]) -> set[object]:
    """Return what no case is about, of everything the two sides have to agree on."""
    shapes: set[object] = {(shape, "text") for shape in get_args(Presentation.__value__)}
    placed = {
        (shape, source) for shape in ("spans", "relations") for source in ("pair", "dialogue")
    }
    whole = {("labels", 1), ("labels", None)}
    kinds = {"same", "different", "bypassed by one", "bypassed by both", "an emoji", "no place"}
    found: set[object] = {*shapes_of(cases)}
    for case in cases:
        found.add((case["format"]["presentation"], case["format"]["maxPaths"]))
        bypassed = case["annotator"]["bypassed"] + case["reviewer"]["bypassed"]
        found.add(("same", "bypassed by one", "bypassed by both")[bypassed])
        found.add("different" if case["items"] else "same")
        if "\N{GRINNING FACE}" in "".join(case["texts"]):
            found.add("an emoji")
        if _has_no_place(case["annotator"]["value"]):
            found.add("no place")
    return (shapes | placed | whole | kinds) - found


def _alike(case: dict[str, Any]) -> list[str]:
    """Return the shipped output types whose answers have the case's shape."""
    wanted = (case["format"]["presentation"], case["format"]["maxPaths"])

    def shape(each: AnswerFormat) -> tuple[str, int | None]:
        return each.presentation, each.max_paths

    return [
        key
        for key, each in SHIPPED.items()
        if shape(each) == wanted and not each.positions_required
    ]


def test_the_cases_cover_every_shape_and_both_kinds_of_places() -> None:
    assert _missing(CASES) == set()
    assert len({case["name"] for case in CASES}) == len(CASES)


@pytest.mark.parametrize("shape", get_args(Presentation.__value__))
def test_a_shape_without_a_case_is_noticed(shape: str) -> None:
    left = [case for case in CASES if case["format"]["presentation"] != shape]

    assert _missing(left)


@pytest.mark.parametrize("side", ["annotator", "reviewer"])
@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_answer_could_have_been_sent(case: dict[str, Any], side: str) -> None:
    sent = case[side]
    kinds = _alike(case)
    assert kinds, "no shipped output type has this shape"

    for kind in kinds:
        output = {
            "kind": kind,
            "value": sent["value"],
            "bypassed": sent["bypassed"],
            "bypass_reason": sent["bypassReason"],
        }
        problems = check_answer_payload(
            {"outputs": [output]},
            OUTPUT_TYPE_CATALOG,
            draft=True,
            bypass_reason_required=False,
            empty_lists_allowed=True,
            expected_dimensions=None,
            expected_outputs=None,
        )
        assert problems == ()


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_is_written_whole(case: dict[str, Any]) -> None:
    assert set(case) == {"name", "source", "format", "texts", "annotator", "reviewer", "items"}
    assert set(case["format"]) == {"presentation", "maxPaths"}
    assert len(case["texts"]) == {"text": 1, "pair": 2}.get(case["source"], len(case["texts"]))
    marks = case["format"]["presentation"] in ("spans", "relations")
    bypassed = case["annotator"]["bypassed"] or case["reviewer"]["bypassed"]
    for item in case["items"]:
        assert set(item) == {"before", "after", "beforeWords", "afterWords"}
        assert item["before"] is not None or item["after"] is not None
        for value, words in (("before", "beforeWords"), ("after", "afterWords")):
            has_words = marks and not bypassed and item[value] is not None
            assert (item[words] is not None) is has_words
