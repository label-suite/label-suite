"""The entities a correction of relations can choose from (system-design §純關係任務的實體).

Covers the requirement "修正區可以選的實體從三處來" of the spec review-workspace-access.

Three places are put together: what the annotator saw, the ends of the submitted relations and the
column the settings declare. The routes are in ``test_review_entities_sources.py``.
"""

import copy
import sys
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from types import CodeType
from typing import Any, ClassVar

import pytest

from app.modules.task import name_search, review_entities
from app.modules.task.answer_check import AnsweredItem, Places
from app.modules.task.review_entities import (
    Named,
    declared_names,
    relation_ends,
    selectable_entities,
    shown_ends,
)

TEXT = "台積電在台北設廠，台積電徵才"
PAIR = ("台積電在台北", "台積電在新竹")
TURNS = ("今天天氣很好", "天氣真的很好", "😀出門嗎")


def _item(*texts: str, places: Places = "text") -> AnsweredItem:
    return AnsweredItem(texts, places, places == "segment")


ONE, TWO, TALK = _item(TEXT), _item(*PAIR, places="segment"), _item(*TURNS, places="utterance")


def _mark(text: str, start: int | None = None, **more: Any) -> dict[str, Any]:
    place = {} if start is None else {"start": start, "end": start + len(text)}
    return {"text": text, **place, **more}


def _all(
    item: AnsweredItem,
    *,
    shown: Sequence[dict[str, Any]] = (),
    submitted: Sequence[dict[str, Any]] = (),
    declared: Sequence[Named] = (),
) -> list[dict[str, Any]]:
    return [dict(mark) for mark in selectable_entities(shown, submitted, declared, item)]


def test_the_three_places_give_one_list_without_doubles() -> None:
    """Scenario: 三處合起來給一份實體 (04-02-S419)."""
    shown = [_mark("台積電", 0), _mark("台北", 4)]
    submitted = [_mark("台積電", 0, label="company"), _mark("設廠", 6)]
    declared = [Named("徵才"), Named("台北")]

    assert _all(ONE, shown=shown, submitted=submitted, declared=declared) == [
        *shown,
        _mark("設廠", 6),
        _mark("徵才", 12),
    ]


def test_a_declared_entity_is_looked_for_in_each_text_of_a_pair() -> None:
    """Scenarios: 宣告的實體在兩段都找到, 只在一段找到, 兩段都找不到 (04-02-S308, S311, S309)."""
    declared = [Named("台積電", "company"), Named("新竹"), Named("沒有這個")]

    assert _all(TWO, declared=declared) == [
        _mark("台積電", 0, label="company", segment=0),
        _mark("台積電", 0, label="company", segment=1),
        _mark("新竹", 4, segment=1),
        _mark("沒有這個"),
    ]


def test_a_text_that_has_an_entity_of_these_words_gets_no_second_one() -> None:
    known = _mark("台積電", 0, segment=0)

    assert _all(TWO, submitted=[known], declared=[Named("台積電")]) == [
        known,
        _mark("台積電", 0, segment=1),
    ]


def test_the_first_place_nothing_else_has_is_taken() -> None:
    """An occurrence that shares a character with an entity is passed over."""
    longer = _mark("台積電在", 0)

    assert _all(ONE, submitted=[longer], declared=[Named("台積電"), Named("電在台")]) == [
        longer,
        _mark("台積電", 9),
        _mark("電在台"),
    ]


def test_words_without_a_place_stand_in_the_list_once() -> None:
    twice = [Named("沒有"), Named("沒有", "x")]

    assert _all(ONE, submitted=[_mark("沒有")], declared=twice) == [_mark("沒有")]


def test_an_end_without_a_place_is_looked_for_as_well() -> None:
    assert _all(ONE, submitted=[_mark("台北", label="place")]) == [_mark("台北", 4, label="place")]


# --- a dialogue -------------------------------------------------------------------------


def test_in_a_dialogue_only_words_that_are_there_once_get_a_place() -> None:
    """Scenario: 對話串裡出現好幾次的不猜."""
    declared = [Named("今天"), Named("天氣"), Named("出門"), Named("沒有")]

    assert _all(TALK, declared=declared) == [
        _mark("今天", 0, utterance=1),
        _mark("天氣"),
        _mark("出門", 1, utterance=3),
        _mark("沒有"),
    ]


def test_words_that_are_twice_in_one_turn_or_overlap_themselves_are_not_once() -> None:
    talk = _item("好好好", "一二一二", places="utterance")

    assert _all(talk, declared=[Named("好好"), Named("一二")]) == [_mark("好好"), _mark("一二")]


def test_the_turn_an_end_was_submitted_with_is_kept_and_no_other_is_meant() -> None:
    known = [_mark("天氣", utterance=1), _mark("天氣", utterance=2), _mark("今天", utterance=2)]
    once = _mark("出門", utterance=3)

    assert _all(TALK, submitted=[*known, once]) == [*known, _mark("出門", 1, utterance=3)]


def test_an_entity_of_these_words_with_a_place_keeps_declared_ones_out() -> None:
    known = _mark("天氣", 2, utterance=1)

    assert _all(TALK, submitted=[known], declared=[Named("天氣")]) == [known]


def test_another_input_next_to_the_text_is_not_looked_in() -> None:
    """A declared column can be an input itself, and its words are of course in it."""
    item = _item("台北設廠", '["台積電", "設廠"]')

    assert _all(item, declared=[Named("台積電"), Named("設廠")]) == [
        _mark("台積電"),
        _mark("設廠", 2),
    ]


def test_where_nothing_can_be_marked_nothing_gets_a_place() -> None:
    raw = _item(TEXT, places="none")

    assert _all(raw, declared=[Named("台北")]) == [_mark("台北")]


# --- where they come from ---------------------------------------------------------------


def _part(text: str, start: float | None = None, **more: Any) -> dict[str, Any]:
    end = None if start is None else start + len(text)
    place = None if start is None else {"segment": more.pop("segment", None)}
    position = None if place is None else {**place, "start": start, "end": end}
    return {"text": text, "position": position, "utterance": None} | more


def _triple(first: object, second: object, relation: object = None) -> dict[str, Any]:
    relation = relation or _part("在")
    return {"first": first, "relation": relation, "second": second, "relation_type": None}


def test_the_ends_of_what_the_annotator_saw_have_the_words_of_their_place() -> None:
    """A prefilled relation the page leaves out for its place gives no entity either."""
    triples = [
        _triple(_part("wrong", 0) | {"position": _place(0, 3)}, _part("台北", 4.0)),
        _triple(_part("台積電", 90), _part("設廠", 6)),
        _triple(_part("設廠", 6), _part("徵才", 12), _part("x", 0.5)),
        _triple(_part(""), _part("徵才", 12)),
        _triple(_part("沒有"), _part("徵才", 12)),
    ]

    assert shown_ends(triples, ONE) == [
        _mark("台積電", 0),
        _mark("台北", 4),
        _mark("沒有"),
        _mark("徵才", 12),
    ]


def _place(start: int, end: int, segment: int | None = None) -> dict[str, Any]:
    return {"segment": segment, "start": start, "end": end}


@pytest.mark.parametrize(
    ("item", "part", "expected"),
    [
        (TWO, _part("新竹", 4, segment=1), _mark("新竹", 4, segment=1)),
        (TWO, _part("新竹", 4, segment=2), None),
        (TWO, _part("新竹", 4, segment=-1), None),
        (TWO, _part("新竹", 4), None),
        (TALK, _part("天氣", 0, utterance=2), _mark("天氣", 0, utterance=2)),
        (TALK, _part("天氣", 0), None),
        (TALK, _part("天氣", 0, utterance=4), None),
        (TALK, _part("天氣", utterance=2), _mark("天氣", utterance=2)),
        (TALK, _part("天氣", utterance=9), _mark("天氣")),
        (ONE, _part("天氣", utterance=1), _mark("天氣")),
    ],
)
def test_a_place_the_item_does_not_have_leaves_the_relation_out(
    item: AnsweredItem, part: dict[str, Any], expected: dict[str, Any] | None
) -> None:
    ends = shown_ends([_triple(part, _part("沒有"))], item)

    assert ends == ([] if expected is None else [expected, _mark("沒有")])


def test_the_ends_of_the_submitted_relations_stay_as_they_are() -> None:
    """Scenario: 受審的三元組不變."""
    subject, thing = _mark("台積電", 0, label="company"), _mark("沒有")
    answer = {"triples": [{"subject": subject, "relation": _mark("在", 3), "object": thing}]}
    before = copy.deepcopy(answer)

    ends = relation_ends(answer)
    _all(ONE, submitted=ends, declared=[Named("沒有")])

    assert ends == [subject, thing]
    assert answer == before
    assert relation_ends(None) == []


class Written(str):
    """A number in the spelling of the file, as ``public_values`` gives it."""

    __slots__ = ()


def _at(start: str, end: str, **more: Any) -> dict[str, Any]:
    return {"start": Written(start), "end": Written(end), **more}


@pytest.mark.parametrize(
    ("item", "value", "expected"),
    [
        (ONE, ["台北", ""], [Named("台北")]),
        (ONE, [{"text": "台北", "label": "place", "id": 3}], [Named("台北", "place")]),
        (ONE, [{"text": "台北", "label": ""}, {"text": "廠", "label": 1}], ["台北", "廠"]),
        (ONE, [_at("4", "6", text="設廠")], [Named("設廠")]),
        (ONE, [_at("4", "6.0", label="place")], [Named("台北", "place")]),
        (ONE, [_at("6", "4"), _at("4", "99"), _at("-1", "2")], []),
        (ONE, [_at("0.5", "2"), _at("1e999", "2")], []),
        (TWO, [_at("4", "6", segment=Written("1"))], [Named("新竹")]),
        (TWO, [_at("4", "6"), _at("4", "6", segment=Written("2"))], []),
        (TALK, [_at("0", "2", utterance=Written("7"))], [Named("天氣")]),
        (TALK, [_at("0", "2"), _at("0", "2", utterance=Written("8"))], []),
        (ONE, [Written("12"), 3, None, True, ["台北"], {}, {"text": 1}, {"name": "x"}], []),
        (ONE, "台北", []),
        (ONE, {"text": "台北"}, []),
        (ONE, None, []),
    ],
)
def test_what_a_declared_column_names(item: AnsweredItem, value: object, expected: Any) -> None:
    """The offsets are only used for the words, and any other form is passed over."""
    names = [each if isinstance(each, Named) else Named(each) for each in expected]

    assert declared_names(value, item, {"7": 2}) == names


def test_half_a_surrogate_pair_is_replaced_before_it_is_looked_for() -> None:
    assert declared_names(["\ud800x"], ONE, {}) == [Named("�x")]


@pytest.mark.parametrize("taken", [15, 16, 17, 40])
def test_a_name_is_found_behind_many_places_that_are_taken(taken: int) -> None:
    """However many of its places others have, the first free one is its own."""
    text = "台積電" * taken + "台積"
    shown = [_mark("台積電", 3 * number) for number in range(taken)]

    found = _all(_item(text), shown=shown, declared=[Named("台積")])

    assert found[taken:] == [_mark("台積", 3 * taken)]


def test_a_name_whose_places_are_all_taken_has_none() -> None:
    shown = [_mark("台積電", 3 * number) for number in range(40)]

    assert _all(_item("台積電" * 40), shown=shown, declared=[Named("台積")])[40:] == [_mark("台積")]


@pytest.mark.parametrize("name", ["門", "出門"])
def test_a_short_name_at_the_end_of_a_turn_is_there_once(name: str) -> None:
    talk = _item("今天出門", "好", places="utterance")

    assert _all(talk, declared=[Named(name)]) == [_mark(name, 4 - len(name), utterance=1)]


class _Watched(str):
    """A text that counts the characters a search inside it goes through."""

    __slots__ = ()
    looked_at: ClassVar[int] = 0

    def find(self, sub: str, start: Any = 0, end: Any = None, /) -> int:
        at = super().find(sub, start, end)
        _Watched.looked_at += (at if at >= 0 else len(self)) - (start or 0)
        return at


@contextmanager
def _counted_lines() -> Iterator[list[int]]:
    """Count the lines the search runs; its own monitoring leaves that of the coverage alone."""
    lines, watch, tool = [0], sys.monitoring, 4
    files = {review_entities.__file__, name_search.__file__}

    def ran(code: CodeType, _line: int) -> Any:
        if code.co_filename not in files:
            return watch.DISABLE
        lines[0] += 1
        return None

    watch.use_tool_id(tool, "search")
    watch.register_callback(tool, watch.events.LINE, ran)
    watch.set_events(tool, watch.events.LINE)
    try:
        yield lines
    finally:
        watch.set_events(tool, 0)
        watch.register_callback(tool, watch.events.LINE, None)
        watch.free_tool_id(tool)


def _numbers(size: int) -> tuple[str, list[str]]:
    """Names that are all different; others take some first places, and one in five is nowhere."""
    names = [f"{number:06}" for number in range(size * 4)]
    return "".join(names), names + [f"n{number:05}" for number in range(size)]


def _beginnings(size: int) -> tuple[str, list[str]]:
    """Names that begin alike and grow one by one, in a text that has them everywhere."""
    base = "".join(chr(0x4E00 + number * number % 97) for number in range(size))
    return base * 40, [base[:length] for length in range(1, size + 1)]


def _endings(size: int) -> tuple[str, list[str]]:
    text, names = _beginnings(size)
    return text[::-1], [name[::-1] for name in names]


def _one_letter(size: int) -> tuple[str, list[str]]:
    """Every name ends at nearly every character."""
    return "a" * (40 * size), ["a" * length for length in range(1, size + 1)]


@pytest.mark.parametrize("places", ["text", "utterance"])
@pytest.mark.parametrize("make", [_numbers, _beginnings, _endings, _one_letter])
def test_the_work_grows_with_what_is_written_and_no_faster(
    make: Callable[[int], tuple[str, list[str]]], places: Places
) -> None:
    """A record of 1 MiB can have every one of these. Not the time is measured, which says more of
    the machine, but the lines that run and the characters a search goes through."""
    costs = []
    for size in (40, 160):
        text, names = make(size)
        _Watched.looked_at = 0
        with _counted_lines() as lines:
            _all(_item(_Watched(text), places=places), declared=[Named(name) for name in names])
        costs.append((lines[0] + _Watched.looked_at) / (len(text) + sum(map(len, names))))

    small, large = costs
    assert small > 1
    assert large <= 1.5 * small


def _covered(size: int) -> tuple[str, list[str]]:
    """One name covers the beginning, in which are all the others."""
    head = "".join(chr(0x4E00 + number) for number in range(size)) * 20
    return head, [head, *(head[at : at + long] for at in range(size) for long in (1, 2, 3))]


def _one_each(size: int) -> tuple[str, list[str]]:
    """Every second name covers all the places of the next one."""
    letters = [chr(0x4E00 + number) for number in range(size * 4)]
    names = [name for letter in letters for name in (letter * 17, letter)]
    return "".join(names[::2]), names


@pytest.mark.parametrize("make", [_covered, _one_each])
def test_names_that_lose_every_place_they_have_do_not_each_search_the_rest(
    make: Callable[[int], tuple[str, list[str]]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The characters count for as much here as the lines, so that one search shows."""
    monkeypatch.setattr(review_entities, "_WALK", 4)
    costs = []
    for size in (40, 160):
        head, names = make(size)
        text = head + "。" * (4 * len(head))
        _Watched.looked_at = 0
        with _counted_lines() as lines:
            found = _all(_item(_Watched(text)), declared=[Named(name) for name in names])
        assert not any(mark.get("start", 0) > len(head) for mark in found)
        assert "start" not in found[1]
        costs.append((lines[0] + _Watched.looked_at) / len(text))

    assert costs[1] <= 1.5 * costs[0]
