"""Unit tests for ``mask_email``, the profile's partial Email (api-contract §getCurrentProfile)."""

import pytest

from app.modules.account.service import mask_email


@pytest.mark.parametrize(
    ("email", "masked"),
    [
        ("ms.chen@gmail.com", "ms.***@gmail.com"),
        ("abcd@example.org", "abc***@example.org"),
        ("abc@example.org", "a***@example.org"),
        ("a@example.org", "a***@example.org"),
    ],
)
def test_01_04_s01_the_local_part_is_masked_by_its_length(email: str, masked: str) -> None:
    """[01-04-S01] Keep three characters of a long local part and one of a short one."""
    assert mask_email(email) == masked


def test_the_domain_is_kept_whole_even_with_several_dots() -> None:
    assert mask_email("first.last.name@mail.example.co.uk") == "fir***@mail.example.co.uk"


def test_the_last_at_sign_splits_local_part_and_domain() -> None:
    assert mask_email('"a@b"@example.org') == '"a@***@example.org'


def test_characters_are_counted_as_code_points() -> None:
    assert mask_email("王小明@example.org") == "王***@example.org"
    assert mask_email("王小明你@example.org") == "王小明***@example.org"


@pytest.mark.parametrize("local", ["abcd", "ms.chen", "someone.with.a.long.name", "x" * 64])
def test_the_result_never_contains_the_whole_local_part(local: str) -> None:
    masked = mask_email(f"{local}@example.org")
    assert masked.split("@", 1)[0] != local
    assert f"{local}@" not in masked
    assert masked.endswith("***@example.org")
