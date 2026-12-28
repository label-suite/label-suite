"""The table of strokes in the repository (#1370, D7, D8); nothing here reaches the network."""

import hashlib
from pathlib import Path

DATA = Path(__file__).parents[2] / "app/core/data/han_strokes.tsv"
SHA_256 = "89a8810439f36305bd40dbff67d7a9a9b840eb681cb5b300a507f9f9c148add2"
"""Printed by scripts/build-han-strokes.py; it only changes with a new version of the sources."""


def _table() -> dict[int, str]:
    rows = [line.split("\t") for line in DATA.read_text("utf-8").splitlines() if line[0] != "#"]
    return {int(strokes): characters for strokes, characters in rows}


def _strokes() -> dict[str, int]:
    return {each: strokes for strokes, characters in _table().items() for each in characters}


def test_the_content_is_the_one_that_was_made() -> None:
    assert hashlib.sha256(DATA.read_bytes()).hexdigest() == SHA_256


def test_it_says_where_it_comes_from() -> None:
    head = [line for line in DATA.read_text("utf-8").splitlines() if line.startswith("#")]

    assert head == [
        "# Strokes of Han characters, made by scripts/build-han-strokes.py; do not edit.",
        "# source: CNS11643中文標準交換碼全字庫, version 20261028, 2026-10-28",
        "# source: Unihan Database kTotalStrokes, version 17.0.0, 2025-07-24",
    ]


def test_every_character_is_there_once_and_in_order() -> None:
    table = _table()
    characters = "".join(table.values())

    assert list(table) == sorted(table)
    assert all(list(each) == sorted(each) for each in table.values())
    assert len(characters) == len(set(characters)) == 101_997


def test_no_common_character_is_missing() -> None:
    assert {chr(code) for code in range(0x4E00, 0xA000)} <= _strokes().keys()


def test_strokes_are_the_ones_counted_in_taiwan() -> None:
    """Scenario: 筆劃照台灣的算法."""
    strokes = _strokes()

    assert [strokes[each] for each in "丁王林陳郭蔡"] == [2, 4, 8, 11, 11, 15]


def test_only_han_characters_are_in_it() -> None:
    strokes = _strokes()

    assert "〇" in strokes
    assert not strokes.keys() & set("。、，１Ａ1a\u2f00々\ue000\uf900")
