"""Unit tests for the deletion code generator (system-design §短碼, design D5).

A deletion code is 6 characters drawn from the 31 upper-case letters and digits left
once ``0``, ``O``, ``1``, ``I`` and ``L`` are removed; it is random, so it carries
nothing about the account.
"""

from app.modules.account.service import new_deletion_code

ALPHABET = frozenset("23456789ABCDEFGHJKMNPQRSTUVWXYZ")


def test_the_alphabet_holds_31_characters_without_the_confusable_ones() -> None:
    assert len(ALPHABET) == 31
    assert not ALPHABET & set("0O1IL")


def test_a_code_is_six_characters_of_the_alphabet() -> None:
    for _ in range(200):
        code = new_deletion_code()
        assert len(code) == 6
        assert set(code) <= ALPHABET


def test_codes_are_not_all_the_same() -> None:
    assert len({new_deletion_code() for _ in range(50)}) > 1
