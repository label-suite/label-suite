"""Unit tests for ``app.core.email_identity`` (login-auth-guard task 3.1).

Spec 01-05 §Email 的識別規則: an Email is normalised (surrounding whitespace removed,
NFKC, case folded) before it is compared, and the 254-character limit is counted after
normalisation. The shape rule (text, one ``@``, text, no whitespace) is shared by the
Seeder command and the registration request (self-register design D9); the frontend
check reuses the same input table (task 6.2).
"""

import pytest

from app.core.email_identity import (
    MAX_EMAIL_LENGTH,
    EmailTooLongError,
    email_has_valid_shape,
    fold_email,
    normalize_email,
)


def test_the_limit_is_254_characters() -> None:
    assert MAX_EMAIL_LENGTH == 254


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("User@Example.com", "user@example.com"),
        ("  user@example.com\t", "user@example.com"),
        ("ＵＳＥＲ＠ＥＸＡＭＰＬＥ．ＣＯＭ", "user@example.com"),  # full-width forms (NFKC)
        ("STRASSE@example.com", "strasse@example.com"),
        ("straße@example.com", "strasse@example.com"),  # casefold, not lower
        ("ﬁle@example.com", "file@example.com"),  # compatibility ligature
        ("no-at-sign", "no-at-sign"),  # the format is not checked here
    ],
)
def test_normalize_email(raw: str, expected: str) -> None:
    assert normalize_email(raw) == expected


def test_two_spellings_of_one_address_normalise_to_the_same_value() -> None:
    """[01-05-S33] Two spellings of one address normalise to the same value."""

    assert normalize_email("Ｕser@EXAMPLE.com") == normalize_email("user@example.com")


@pytest.mark.parametrize(
    "raw", ["User@Example.com", "straße@example.com", "ＡＢＣ@example.com", "İstanbul@example.com"]
)
def test_normalising_twice_changes_nothing(raw: str) -> None:
    once = normalize_email(raw)

    assert normalize_email(once) == once


def test_exactly_254_characters_after_normalising_is_accepted() -> None:
    local = "a" * (254 - len("@example.com"))

    assert len(normalize_email(f"{local.upper()}@example.com")) == 254


def test_255_characters_after_normalising_is_rejected() -> None:
    """[01-05-S35] 255 characters after normalising is rejected."""

    local = "a" * (255 - len("@example.com"))

    with pytest.raises(EmailTooLongError):
        normalize_email(f"{local}@example.com")


def test_the_limit_is_counted_after_normalising_not_on_the_input() -> None:
    local = "a" * (254 - len("@example.com"))
    padded = f"   {local}@example.com   "  # 260 characters as typed

    assert len(normalize_email(padded)) == 254


def test_input_that_grows_past_the_limit_when_normalised_is_rejected() -> None:
    # "ß" is one character but case-folds to "ss": 130 typed characters become 255.
    with pytest.raises(EmailTooLongError):
        normalize_email("ß" * 125 + "@x.io")


def test_the_error_does_not_echo_the_address() -> None:
    raw = "secret-person" + "a" * 300 + "@example.com"

    with pytest.raises(EmailTooLongError) as caught:
        normalize_email(raw)

    assert "secret-person" not in str(caught.value)


# --- the Email shape rule (self-register task 2.1, design D9, clarification D8) ---------


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("user.example.com", False),  # no @
        ("a b@example.com", False),  # whitespace
        ("@example.com", False),  # nothing before @
        ("user@", False),  # nothing after @
        ("user@example.com", True),
    ],
)
def test_email_has_valid_shape(value: str, expected: bool) -> None:
    assert email_has_valid_shape(value) is expected


@pytest.mark.parametrize("value", ["a@b@c", "user@example.com\n", "user@exa mple.com"])
def test_the_shape_must_match_the_whole_value(value: str) -> None:
    assert email_has_valid_shape(value) is False


def test_fold_email_does_not_check_the_length() -> None:
    raw = "A" * (255 - len("@example.com")) + "@Example.com"

    folded = fold_email(raw)

    assert len(folded) == 255
    assert folded == folded.lower()


@pytest.mark.parametrize(
    "raw",
    [
        "User@Example.com",
        "  straße@example.com ",
        "ＵＳＥＲ＠ＥＸＡＭＰＬＥ．ＣＯＭ",
        "ﬁle@example.com",
    ],
)
def test_fold_email_matches_normalize_email_within_the_limit(raw: str) -> None:
    assert fold_email(raw) == normalize_email(raw)
