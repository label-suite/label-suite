"""The order of names and of sample IDs (#1370; specs list-sorting, design D3).

Every expected order is written out; nothing here asks the program for it. The examples of the
spec pages carry no number, because their own lists have to prove them (D6).
"""

import random
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest

from app.core import text_order
from app.core.text_order import exact_key, sample_id_key, text_key

NAMES: dict[str, Sequence[str]] = {
    "characters of the task list": ("2026", "Alpha", "beta", "丁", "王", "林", "陳"),
    "people": ("Amy", "bob", "丁語彤", "林佳蓉", "陳思妤"),
    "tasks": ("2026 評估", "Alpha", "丁類標記", "林業問答", "陳述分類"),
    "addresses and names": ("amy@example.com", "Bob", "丁語彤"),
    "addresses": ("amy@example.com", "Bob@example.com", "carl@example.com"),
    "what the spec pages leave open": (
        *("-甲", "あ", "🙂", "10", "2", "eb", "éa", "f", "丁", "丁語彤", "陳", "々"),
    ),
    "punctuation the sources count strokes for": ("、乙", "。甲", "1", "丁"),
    "Latin letters that are not in the alphabet": ("z", "zz", "æ", "ø", "丁"),
    "digits of another script are other text": ("٣", "0", "9"),
    "simplified by its own strokes": ("丁", "陈", "陳"),
    "the shorter one first": ("", "a", "a ", "a b", "a1", "ab"),
    "marks on one letter": ("e", "ea", "è", "é", "éa", "ế", "f"),
    "the same strokes by code": ("郭", "陳"),
}


def _shuffled(values: Sequence[str]) -> list[list[str]]:
    chance = random.Random(1370)  # noqa: S311 - only another order of made-up names
    return [chance.sample(values, len(values)) for _ in range(20)]


@pytest.mark.parametrize("expected", NAMES.values(), ids=NAMES.keys())
def test_names_are_in_the_written_order(expected: Sequence[str]) -> None:
    """Scenarios: 規格頁的名稱順序; 規格沒寫的字也有固定的位置; 電子郵件不分大小寫."""
    for mixed in _shuffled(expected):
        assert sorted(mixed, key=text_key) == list(expected)
    assert len({text_key(each) for each in expected}) == len(expected)


@pytest.mark.parametrize(
    "same",
    [
        ("Alpha", "alpha", "Ａｌｐｈａ", "Al\u200bpha", "\ufeffAlpha", "Alpha\ufe0f"),
        ("é", "e\u0301", "É", "e\u200b\u0301"),
        ("①", "1", "１"),
        ("", "\u200b", "\u200d\ufe0f\u00ad", "\x00\x7f\x9f"),
        ("❤", "❤\ufe0f"),
        ("が", "か\u3099"),
        ("Straße", "STRASSE"),
        ("郎", "\uf92c"),
    ],
)
def test_names_that_differ_in_what_does_not_count_are_equal(same: Sequence[str]) -> None:
    """Scenario: 只有大小寫、全半形或看不見的字元不同."""
    assert len({text_key(each) for each in same}) == 1


@pytest.mark.parametrize("names", NAMES.values(), ids=NAMES.keys())
def test_an_unseen_character_changes_no_key(names: Sequence[str]) -> None:
    """A text with one is looked at one character at a time, any other as a whole."""
    assert [text_key(f"{name}\u200b") for name in names] == [text_key(name) for name in names]


def test_full_width_digits_do_not_contradict_themselves() -> None:
    """In the prototype 0 < 1 = １ < 0, so its order depends on what is compared first."""
    expected = ["0", "1", "１b"]

    for mixed in _shuffled(expected):
        assert sorted(mixed, key=text_key) == expected


IDS: dict[str, Sequence[str]] = {
    "numbers first and by size": ("2", "10", "A3", "b1"),
    "five thousand digits": ("9", "8" * 5_000, "8" * 4_999 + "9"),
    "zero": ("0", "1", "00010", "10-1"),
    "no number at all": ("3", "", "-1", "1.5", "a"),
}


@pytest.mark.parametrize("expected", IDS.values(), ids=IDS.keys())
def test_sample_ids_are_in_the_written_order(expected: Sequence[str]) -> None:
    """Scenario: 樣本 ID 的數字照大小排."""
    for mixed in _shuffled(expected):
        assert sorted(mixed, key=sample_id_key) == list(expected)


@pytest.mark.parametrize("same", [("007", "7", "７"), ("0", "000"), ("Ab", "aB")])
def test_sample_ids_of_one_size_are_equal(same: Sequence[str]) -> None:
    """Scenario: 位數很多與開頭是 0 的樣本 ID."""
    assert len({sample_id_key(each) for each in same}) == 1


def test_the_exact_key_tells_apart_what_the_others_do_not() -> None:
    assert exact_key("Alpha") < exact_key("alpha")
    assert exact_key("007") < exact_key("7")
    assert exact_key("Ａ") != exact_key("A")


KEYS: Sequence[Callable[[str], str]] = (text_key, sample_id_key, exact_key)


@pytest.mark.parametrize("key", KEYS)
def test_a_key_is_one_string_a_database_can_store(key: Callable[[str], str]) -> None:
    """In UTF-8 it sorts by its bytes as it does here, so ``COLLATE "C"`` gives the same order."""
    awkward = ["\ud800", "a\udfff", "\x00", "1\x00", "\U0010ffff", "王é1-々", "丁\ud83d", "12"]
    keys = [key(each) for each in awkward]

    assert all(type(each) is str for each in keys)
    assert not any("\x00" in each or "\ud800" <= mark <= "\udfff" for each in keys for mark in each)
    assert sorted(keys) == sorted(keys, key=str.encode)


def test_a_half_character_is_other_text() -> None:
    assert text_key("-") < text_key("\ud800") < text_key("0")


def test_the_table_is_read_once_even_by_many_threads(monkeypatch: pytest.MonkeyPatch) -> None:
    reads = []
    read = Path.read_text

    def counted(path: Path, *args: str, **kwargs: str) -> str:
        reads.append(path)
        return read(path, *args, **kwargs)

    text_order.forget_strokes()
    monkeypatch.setattr(Path, "read_text", counted)
    together = Barrier(8)

    def first(_: int) -> str:
        together.wait()
        return text_key("王")

    with ThreadPoolExecutor(8) as threads:
        assert len(set(threads.map(first, range(8)))) == 1
    assert len(reads) == 1


def test_a_table_that_cannot_be_read_is_a_fault(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """There is no other order to fall back to."""
    text_order.forget_strokes()
    monkeypatch.setattr(text_order, "STROKES", tmp_path / "gone.tsv")
    try:
        with pytest.raises(FileNotFoundError):
            text_key("王")
        with pytest.raises(FileNotFoundError):
            text_key("王")
    finally:
        text_order.forget_strokes()
