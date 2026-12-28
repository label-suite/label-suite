"""Drawing the items of a run and handing them out (trial-rounds system-design §抽樣與指派).

Spec ``task-publication`` "同一輪裡的樣本不重複且筆數剛好", "試標的每一筆剛好指派給最少標記者數
位", "正式標記取全部剩餘樣本並輪流指派" and ``dataset-item-source`` "清單順序看不出來源的順序".
The balance is checked on every prefix of the list, not only on its totals, because
annotators may stop anywhere.
"""

import hashlib
import itertools
import uuid
from collections import Counter
from collections.abc import Sequence

import pytest

from app.modules.task.run_selection import (
    SELECTION_ALGORITHM_VERSION,
    SelectionShortageError,
    Slot,
    assign_trial,
    digest,
    draw,
    new_seed,
    rotate_official,
)

SEED = "a" * 32


def _ids(count: int, salt: str = "item") -> list[uuid.UUID]:
    """Return ``count`` identifiers, the same on every run."""
    return [uuid.uuid5(uuid.NAMESPACE_OID, f"{salt}-{n}") for n in range(count)]


def _by_item(slots: Sequence[Slot]) -> dict[uuid.UUID, list[uuid.UUID]]:
    found: dict[uuid.UUID, list[uuid.UUID]] = {}
    for slot in slots:
        found.setdefault(slot.item_id, []).append(slot.member_id)
    return found


def _spread(members: Sequence[uuid.UUID], given: Sequence[uuid.UUID]) -> int:
    counts = Counter(given)
    return max(counts[m] for m in members) - min(counts[m] for m in members)


# --- 抽樣 -------------------------------------------------------------------------------


def test_the_same_seed_draws_the_same_rounds_whatever_order_the_source_gives() -> None:
    """Scenario: 同一顆種子重現同一次抽樣."""
    items = _ids(100)

    def rounds(source: list[uuid.UUID]) -> tuple[tuple[uuid.UUID, ...], ...]:
        first = draw(source, frozenset(), SEED, 20)
        return first, draw(source, frozenset(first), SEED, 20)

    first, second = rounds(items)
    assert (first, second) == rounds(items[::-1])
    assert (len(first), len(second)) == (20, 20)
    assert not set(first) & set(second)
    assert set(first) | set(second) <= set(items)


def test_the_list_order_says_nothing_about_the_source_order() -> None:
    """Scenario: 來源倒過來時清單不變."""
    items = _ids(100)

    drawn = draw(items, frozenset(), SEED, None)

    assert drawn == draw(items[::-1], frozenset(), SEED, None)
    assert set(drawn) == set(items)
    assert list(drawn) not in (items, items[::-1])


def test_the_order_is_the_hash_of_the_seed_and_the_identifier() -> None:
    """The rule itself, spelled out, so a stored seed replays it without this module."""
    items = _ids(30)
    expected = sorted(items, key=lambda i: hashlib.sha256(SEED.encode() + i.bytes).digest())

    assert list(draw(items, frozenset(), SEED, None)) == expected
    assert SELECTION_ALGORITHM_VERSION == "sha256-order/1+balanced-pairs/1"


def test_another_seed_draws_another_sample() -> None:
    items = _ids(100)

    assert draw(items, frozenset(), SEED, 20) != draw(items, frozenset(), "b" * 32, 20)
    assert len({new_seed() for _ in range(50)}) == 50
    assert len(new_seed()) == 32


def test_the_official_run_takes_everything_that_is_left() -> None:
    items = _ids(100)
    used = frozenset(draw(items, frozenset(), SEED, 20))

    left = draw(items, used, SEED, None)

    assert set(left) == set(items) - used


@pytest.mark.parametrize("count", [81, 100, None])
def test_a_short_pool_is_refused_and_never_shrunk(count: int | None) -> None:
    items = _ids(100)
    used = frozenset(items[:20] if count is not None else items)

    with pytest.raises(SelectionShortageError):
        draw(items, used, SEED, count)


# --- 試標指派 ---------------------------------------------------------------------------


def test_every_item_gets_its_annotators_and_the_work_is_even_at_every_point() -> None:
    """Scenario: 每一筆剛好幾位而且筆數平均."""
    items, members = _ids(20), _ids(5, "member")

    slots = assign_trial(items, members, 3)

    assert len(slots) == 60
    assert list(_by_item(slots)) == items
    assert all(len(set(given)) == 3 == len(given) for given in _by_item(slots).values())
    assert [slot.slot_no for slot in slots] == [1, 2, 3] * 20
    assert Counter(slot.member_id for slot in slots) == dict.fromkeys(members, 12)
    for stop in range(1, 21):
        assert _spread(members, [s.member_id for s in slots[: stop * 3]]) <= 1


@pytest.mark.parametrize(
    ("member_count", "per_item"),
    [(m, k) for m in (2, 3, 4, 5, 7, 10) for k in range(1, m + 1)] + [(1, 1), (23, 9), (40, 39)],
)
def test_every_prefix_is_balanced_for_every_team_size(member_count: int, per_item: int) -> None:
    items, members = _ids(60), _ids(member_count, "member")

    given = _by_item(assign_trial(items, members, per_item))

    seen: list[uuid.UUID] = []
    for item in items:
        assert len(set(given[item])) == per_item == len(given[item])
        seen.extend(given[item])
        assert _spread(members, seen) <= 1


def test_one_annotator_per_item_shares_the_items_out() -> None:
    """[03-03-S454] Scenario: 最少一位時試標每一筆只給一個人."""
    items, members = _ids(6), _ids(3, "member")

    slots = assign_trial(items, members, 1)

    assert [slot.item_id for slot in slots] == items
    assert {slot.slot_no for slot in slots} == {1}
    assert Counter(slot.member_id for slot in slots) == dict.fromkeys(members, 2)


def test_the_people_who_annotate_together_vary() -> None:
    """Scenario: 一起標的人有變化."""
    members = _ids(4, "member")

    given = _by_item(assign_trial(_ids(6), members, 2))

    pairs = Counter(frozenset(pair) for pair in given.values())
    assert pairs == {frozenset(pair): 1 for pair in itertools.combinations(members, 2)}


def test_a_larger_team_is_linked_through_shared_items() -> None:
    """Not every pair meets, but no group is cut off from the rest (system-design)."""
    members = _ids(10, "member")
    given = _by_item(assign_trial(_ids(200), members, 2))
    reached, frontier = {members[0]}, [members[0]]
    while frontier:
        current = frontier.pop()
        for pair in given.values():
            for other in pair:
                if current in pair and other not in reached:
                    reached.add(other)
                    frontier.append(other)

    assert reached == set(members)
    assert len({frozenset(pair) for pair in given.values()}) == 41


def test_with_just_enough_annotators_everyone_annotates_everything() -> None:
    """Scenario: 標記員剛好等於最少標記者數."""
    members = _ids(3, "member")

    given = _by_item(assign_trial(_ids(20), members, 3))

    assert all(set(pair) == set(members) for pair in given.values())


def test_the_same_list_and_members_are_always_assigned_the_same_way() -> None:
    items, members = _ids(50), _ids(7, "member")

    assert assign_trial(items, members, 3) == assign_trial(items, members, 3)


@pytest.mark.parametrize("per_item", [0, 4])
def test_more_annotators_than_there_are_is_refused(per_item: int) -> None:
    with pytest.raises(SelectionShortageError):
        assign_trial(_ids(2), _ids(3, "member"), per_item)


# --- 正式標記輪流 -----------------------------------------------------------------------


def test_the_official_run_gives_each_item_to_one_annotator_in_turn() -> None:
    """Scenario: 正式標記一筆一個人且輪流分派."""
    items, members = _ids(80), _ids(3, "member")

    slots = rotate_official(items, members)

    assert [slot.item_id for slot in slots] == items
    assert {slot.slot_no for slot in slots} == {1}
    counts = Counter(slot.member_id for slot in slots)
    assert [counts[member] for member in members] == [27, 27, 26]
    for stop in range(1, 81):
        assert _spread(members, [s.member_id for s in slots[:stop]]) <= 1


def test_the_official_run_needs_an_annotator() -> None:
    with pytest.raises(SelectionShortageError):
        rotate_official(_ids(2), [])


def test_the_digest_is_of_the_ordered_public_identifiers() -> None:
    items = _ids(3)
    expected = hashlib.sha256("\n".join(str(item) for item in items).encode()).hexdigest()

    assert digest(items) == expected
    assert digest(items[::-1]) != expected
