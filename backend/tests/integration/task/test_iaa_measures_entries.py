"""The agreement on marked texts and relations, from the answers to the result (iaa-computing 4.2).

Spec ``iaa-measures`` 「實體與關係以兩兩比對的 F1 計算」, 「序列標註以字元長度加權的單位化 Alpha
計算」, 「存下的作答不合理時算失敗」 and 「對話串的序列標註不把整串當成一段」.
"""

from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from tests.conftest import make_test_database_settings
from tests.support.iaa import RoundState, worker_app
from tests.support.iaa_answers import (
    Sent,
    add_answered_round,
    computed,
    only,
    real_selector,
    spans,
)

pytestmark = pytest.mark.integration

ENTITY, RELATION, SEQUENCE = "entity_recognition", "relation_identification", "sequence_tagging"
TEN = "0123456789"
PAIR = {"records": [{"left": TEN, "right": TEN}] * 2, "roles": {"left": "input", "right": "input"}}


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _computed(
    worker: LabelSuiteCelery,
    db: AsyncSession,
    key: str,
    items: Sequence[Mapping[str, Any]],
    **more: Any,
) -> RoundState:
    made = await add_answered_round(
        db,
        [{name: Sent({key: value}) for name, value in item.items()} for item in items],
        outputs=(key,),
        **{"records": [{"text": TEN}] * len(items), **more},
    )
    return await computed(worker, db, made)


def _marked(*ranges: tuple[int, int], **where: int) -> dict[str, Any]:
    return spans(*((start, end, "PER") for start, end in ranges), **where)


async def test_every_two_annotators_are_compared(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 三位標記員兩兩比對後取平均."""
    one, two, three = (0, 1), (2, 3), (4, 5)

    entry = only(
        await _computed(
            worker,
            account_db,
            ENTITY,
            [
                {"a": _marked(one, two), "b": _marked(one, three), "c": _marked(one, two)},
                {"a": _marked((6, 7)), "b": _marked((6, 7))},
            ],
        )
    )

    assert (entry["value"], entry["std"]) == (0.722222222222, 0.254587538609)
    assert entry["algorithm_version"] == "pairwise-entry-f1/1"


@pytest.mark.parametrize(("key", "value"), [(ENTITY, 0.0), (SEQUENCE, -0.225)])
async def test_two_segments(
    worker: LabelSuiteCelery, account_db: AsyncSession, key: str, value: float
) -> None:
    """[05-02-S198] Scenario: 項目對兩段的同起訖範圍不算一致."""
    item = {"a": _marked((0, 4), segment=0), "b": _marked((0, 4), segment=1)}

    entry = only(await _computed(worker, account_db, key, [item, item], **PAIR))

    assert entry["value"] == value


async def test_two_utterances(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S199] Scenario: 不同發言的同起訖實體不算一致."""
    item = {"a": _marked((0, 4), utterance=1), "b": _marked((0, 4), utterance=2)}

    assert only(await _computed(worker, account_db, ENTITY, [item, item]))["value"] == 0


def _triple(subject: Any, relation: Any, object_: Any) -> dict[str, Any]:
    return {
        "triples": [
            {"subject": subject, "relation": relation, "object": object_, "type": "has_aspect"}
        ]
    }


def _placed(text: str, start: int, **more: Any) -> dict[str, Any]:
    return {"text": text, "start": start, "end": start + len(text), **more}


async def test_a_trigger_elsewhere(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S200] Scenario: 關係觸發詞的位置不同不算一致."""
    item = {
        name: _triple(_placed("01", 0), _placed("x", at), _placed("9", 9))
        for name, at in (("a", 3), ("b", 5))
    }

    assert only(await _computed(worker, account_db, RELATION, [item, item]))["value"] == 0


async def test_an_end_without_a_place(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S201] Scenario: 沒有位置的一端用文字比; the kind of the entity does not matter."""
    item = {
        name: _triple({"text": "implied", "label": label}, _placed("x", 3), _placed("9", 9))
        for name, label in (("a", "target"), ("b", "aspect"))
    }

    assert only(await _computed(worker, account_db, RELATION, [item, item]))["value"] == 1


async def test_the_same_words_elsewhere(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S202] Scenario: 沒有位置的同樣文字在不同發言不算一致."""
    item = {
        name: _triple(*({"text": word, "utterance": turn} for word in ("s", "r", "o")))
        for name, turn in (("a", 1), ("b", 2))
    }

    assert only(await _computed(worker, account_db, RELATION, [item, item]))["value"] == 0


async def test_exactly_the_threshold(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """Scenario: 剛好等於門檻, the value."""
    common = [(0, 1), (1, 2), (2, 3), (3, 4)]
    own = {"a": (4, 5), "b": (5, 6), "c": (6, 7)}
    items = [
        {name: _marked(*common, last) for name, last in own.items()},
        {"a": _marked((0, 1))},
    ]

    entry = only(await _computed(worker, account_db, ENTITY, items))

    assert (entry["value"], entry["std"]) == (0.8, 0.0)


# --- 序列標註 ---


async def test_items_with_other_numbers_of_annotators(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 各筆人數不同時合起來算."""
    items = [
        {"a": _marked((0, 4)), "b": _marked((2, 4))},
        {name: _marked((0, 4)) for name in "abc"},
    ]

    entry = only(await _computed(worker, account_db, SEQUENCE, items))

    assert entry["value"] == 0.833333333333
    assert (entry["annotator_count"], entry["item_count"]) == (3, 2)
    assert entry["algorithm_version"] == "u-alpha/1"


async def test_the_last_character_that_is_shown_is_inside(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 長度照標記員看到的文字."""
    first = '{"ref": [1], "text": {"n": 1.10, "e": "\\ud83d\\ude00"}}'
    records = f'[{first}, {{"ref": 1, "text": "\\ud83d\\ude00"}}, {first}]'
    shown = '{\n  "n": 1.10,\n  "e": "😀"\n}'
    items = [
        {name: _marked((len(shown) - 1, len(shown))) for name in "ab"},
        {name: _marked((0, 1)) for name in "ab"},
    ]

    state = await _computed(
        worker,
        account_db,
        SEQUENCE,
        items,
        records=records.encode(),
        roles={"ref": "evidence", "text": "input"},
    )

    assert only(state)["value"] == 1


@pytest.mark.parametrize("own", [True, False], ids=["shared", "of one annotator"])
async def test_a_place_outside_the_text_ends_the_round(
    worker: LabelSuiteCelery, account_db: AsyncSession, own: bool
) -> None:
    """Scenario: 位置超出原文."""
    outside = {"a": _marked((8, 11))} | ({"b": _marked((0, 1))} if own else {})

    state = await _computed(
        worker, account_db, SEQUENCE, [{"a": _marked((0, 1)), "b": _marked((0, 1))}, outside]
    )

    assert (state.status, state.job.failure_code) == ("failed", "answer_out_of_text")
    assert state.result is None


def _talk(*turns: str) -> dict[str, Any]:
    """Return a dataset of two items, both this dialogue, with its settings."""
    talk = [{"text": text, "speaker": "Ann"} for text in turns]
    thread = {"column": "talk", "text": "text", "speaker": "speaker"}
    return {
        "records": [{"talk": talk}] * 2,
        "roles": {"talk": "input"},
        "config": {"thread_field_map": {**thread, "turn_id": None, "reply_to": None}},
    }


async def test_every_turn_is_a_text(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """Scenario: 對話串的每一則各是一段; by hand the same as a pair marked on both sides."""
    item = {"a": _marked((0, 4), utterance=1), "b": _marked((0, 4), utterance=2)}

    entry = only(await _computed(worker, account_db, SEQUENCE, [item, item], **_talk(TEN, TEN)))

    assert entry["value"] == -0.225


async def test_the_length_of_a_dialogue_is_that_of_its_turns(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """By hand, turns of 4, 6, 3 and 7 characters, 20 for each of two items.

    ``a`` marks 0-4 of the second turn and ``b`` 2-4 of it, twice. Both cover 80 characters:
    12 marked and 68 not. They agree on 2 + 16 characters of an item, so on 72 of the 80 (once
    for each of them), and what a unit agrees with itself is 2 * (16 + 16 + 4 + 18) = 108. So
    the value is 1 - 8 * (6400 - 108) / (80 * (6400 - 144 - 4624)) = 1 - 50336 / 130560.
    """
    item = {"a": _marked((0, 4), utterance=2), "b": _marked((2, 4), utterance=2)}
    talk = _talk("Hi A", "012345", "Yes", "Bye now")

    entry = only(await _computed(worker, account_db, SEQUENCE, [item, item], **talk))

    assert entry["value"] == 0.614460784314


async def test_a_place_outside_its_turn_ends_the_round(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """The dialogue is long enough for it, and the third turn is not there."""
    for place in (_marked((3, 5), utterance=1), _marked((0, 1), utterance=3)):
        item = {"a": place, "b": _marked((0, 1), utterance=1)}

        state = await _computed(worker, account_db, SEQUENCE, [item, item], **_talk("four", TEN))

        assert (state.status, state.job.failure_code) == ("failed", "answer_out_of_text")
        assert state.result is None


@pytest.mark.parametrize("key", [ENTITY, SEQUENCE])
async def test_too_many_pairs_end_the_round(
    worker: LabelSuiteCelery, account_db: AsyncSession, key: str
) -> None:
    """Scenario: 標記員配對超過上限, for a measure with one cell per pair."""
    made = await add_answered_round(
        account_db,
        [{name: Sent({key: _marked((0, 4))}) for name in "abc"}] * 2,
        outputs=(key,),
        records=[{"text": TEN}] * 2,
    )

    state = await computed(worker, account_db, made, real_selector(limit=2))

    assert (state.status, state.job.failure_code) == ("failed", "too_many_pairs")
