"""Who reviews which unit (annotation-review-assignment D2; spec review-assignment "新的單位給待審
最少的人", "試標同一筆交給同一位審核員").

``distribute`` hands out everything that waits, one after the other. The reference below does the
same by counting everybody's work anew each time, and both have to agree on random boards.
"""

import random
import uuid
from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.task.review_distribution import (
    GRANULARITY,
    Granularity,
    ItemReview,
    WaitingUnit,
    distribute,
    holders_of,
)
from app.modules.task.work_states import RUN_TYPES

JIA, YI, BING = (uuid.UUID(int=number) for number in (1, 2, 3))
THREE = (JIA, YI, BING)
AT = datetime(2026, 12, 24, 9, 0, tzinfo=UTC)


def _item(number: int) -> uuid.UUID:
    return uuid.UUID(int=1000 + number)


def _unit(number: int, item: int | None = None) -> WaitingUnit:
    """Return the waiting unit ``number``, on an item of its own unless ``item`` is given."""
    return WaitingUnit(uuid.UUID(int=5000 + number), _item(number if item is None else item))


def _shares(units: Sequence[WaitingUnit], found: Mapping[uuid.UUID, uuid.UUID]) -> list[uuid.UUID]:
    return [found[unit.assignment_id] for unit in units]


def test_each_stage_has_one_granularity() -> None:
    assert GRANULARITY == {"dry_run": "item", "official_run": "unit"}
    assert set(GRANULARITY) == set(RUN_TYPES)


@pytest.mark.parametrize(
    ("load", "expected"),
    [
        ({JIA: 3, YI: 1, BING: 2}, YI),
        ({JIA: 2, YI: 2, BING: 2}, JIA),
        ({YI: 1, BING: 1}, JIA),
        ({JIA: 5, BING: 5}, YI),
    ],
    ids=["the least", "a tie goes down the roster", "nothing yet", "not in the load"],
)
def test_a_new_unit_goes_to_whoever_has_the_least(
    load: dict[uuid.UUID, int], expected: uuid.UUID
) -> None:
    """The three boards of 04-02-S421, as arithmetic."""
    unit = _unit(1)

    assert distribute([unit], THREE, load, {}, by="unit") == {unit.assignment_id: expected}


def test_many_units_are_evened_out_one_by_one() -> None:
    units = [_unit(number) for number in range(8)]

    found = distribute(units, THREE, {JIA: 4, YI: 1}, {}, by="unit")

    assert _shares(units, found) == [BING, YI, BING, YI, BING, YI, BING, JIA]


def test_nobody_to_take_them_leaves_them_waiting() -> None:
    assert distribute([_unit(1)], (), {JIA: 1}, {}, by="unit") == {}
    assert distribute([], THREE, {}, {}, by="item") == {}


def test_two_units_of_one_item_are_one_piece_of_work_in_a_dry_run() -> None:
    units = [_unit(1, 1), _unit(2, 1), _unit(3, 2), _unit(4, 3), _unit(5, 3)]

    by_item = distribute(units, (JIA, YI), {}, {}, by="item")
    by_unit = distribute(units, (JIA, YI), {}, {}, by="unit")

    assert _shares(units, by_item) == [JIA, JIA, YI, JIA, JIA]
    assert _shares(units, by_unit) == [JIA, YI, JIA, YI, JIA]


def _review(reviewer: uuid.UUID, *, sent: int | None = None, item: int = 1) -> ItemReview:
    """Return a unit of the item that is ``reviewer``'s, reviewed ``sent`` hours in or pending."""
    return ItemReview(_item(item), reviewer, None if sent is None else AT + timedelta(hours=sent))


@pytest.mark.parametrize(
    ("reviews", "reviewers", "expected"),
    [
        ([_review(YI, sent=1), _review(JIA)], THREE, JIA),
        ([_review(YI, sent=1), _review(JIA, sent=2)], THREE, JIA),
        ([_review(JIA, sent=2), _review(YI, sent=1)], THREE, JIA),
        ([_review(YI, sent=1), _review(JIA, sent=2)], (YI, BING), YI),
        ([_review(YI), _review(JIA, sent=2)], (JIA, BING), JIA),
        ([_review(YI), _review(JIA, sent=2)], (BING,), BING),
        ([], THREE, BING),
    ],
    ids=[
        "still has the item",
        "reviewed it last",
        "in any order",
        "the last one is gone",
        "the holder is gone",
        "both are gone",
        "nobody had it",
    ],
)
def test_an_item_stays_with_its_reviewer_in_a_dry_run(
    reviews: list[ItemReview], reviewers: tuple[uuid.UUID, ...], expected: uuid.UUID
) -> None:
    """The three orders of spec 04-02 §審核指派 第 10 條; the least is BING throughout."""
    unit = _unit(9, 1)
    load = {JIA: 4, YI: 3}

    found = distribute([unit], reviewers, load, holders_of(reviews, reviewers), by="item")

    assert found == {unit.assignment_id: expected}


@pytest.mark.parametrize(("sent", "expected"), [(None, YI), (1, BING)])
def test_an_item_counts_again_only_for_whoever_has_none_of_it(
    sent: int | None, expected: uuid.UUID
) -> None:
    """YI has one item pending, BING one; what YI gets of item 1 decides who is next."""
    held, new = _unit(1, 1), _unit(2, 2)
    holders = holders_of([_review(YI, sent=sent)], (YI, BING))

    found = distribute([held, new], (YI, BING), {YI: 1, BING: 1}, holders, by="item")

    assert _shares([held, new], found) == [YI, expected]


def _reference(
    units: Sequence[WaitingUnit],
    reviewers: Sequence[uuid.UUID],
    load: Mapping[uuid.UUID, int],
    reviews: Sequence[ItemReview],
    by: Granularity,
) -> dict[uuid.UUID, uuid.UUID]:
    """Hand out one unit at a time and count what everybody has from the start each time."""
    given: dict[uuid.UUID, uuid.UUID] = {}
    items = {unit.assignment_id: unit.item_id for unit in units}
    for unit in units:
        mine = [(items[key], who) for key, who in given.items()]
        if by == "unit":
            counts = {who: load.get(who, 0) + Counter(w for _, w in mine)[who] for who in reviewers}
        else:
            had = {(r.item_id, r.reviewer) for r in reviews if r.reviewed_at is None}
            counts = {
                who: load.get(who, 0) + len({i for i, w in mine if w == who and (i, w) not in had})
                for who in reviewers
            }
            given_item = [w for i, w in mine if i == unit.item_id]
            own = [r for r in reviews if r.item_id == unit.item_id and r.reviewer in reviewers]
            pending = [r.reviewer for r in own if r.reviewed_at is None]
            sent = sorted((r.reviewed_at, n) for n, r in enumerate(own) if r.reviewed_at)
            stays = [*given_item, *pending, *([own[sent[-1][1]].reviewer] if sent else [])]
            if stays:
                given[unit.assignment_id] = stays[0]
                continue
        given[unit.assignment_id] = min(reviewers, key=lambda who: counts[who])
    return given


@pytest.mark.parametrize("by", ["unit", "item"])
def test_random_boards_end_like_counting_anew_every_time(by: Granularity) -> None:
    draw = random.Random(1327)  # noqa: S311 - a fixed seed makes the boards repeatable
    for _ in range(300):
        people = [uuid.UUID(int=number) for number in range(1, draw.randint(2, 7))]
        reviewers = draw.sample(people, draw.randint(1, len(people)))
        load = {
            who: draw.randint(0, 4) for who in draw.sample(people, draw.randint(0, 3) % len(people))
        }
        units = sorted(
            (_unit(number, draw.randint(1, 6)) for number in range(draw.randint(0, 14))),
            key=lambda unit: unit.item_id,
        )
        moments = draw.sample(range(100), 6)
        reviews = [
            _review(draw.choice(people), sent=draw.choice([None, moment]), item=item)
            for item, moment in enumerate(moments, start=1)
            if draw.random() < 0.6
        ]
        found = distribute(units, reviewers, load, holders_of(reviews, reviewers), by=by)

        assert found == _reference(units, reviewers, load, reviews, by)
