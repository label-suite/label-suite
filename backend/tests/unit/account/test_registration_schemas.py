"""Unit tests for the registration request schemas (self-register task 3.1).

Spec ``self-registration`` "送出註冊的欄位驗證" at the schema layer: ``name`` trimmed to 1
to 100 characters, ``email`` trimmed to 1 to 320 characters with the shared shape rule
and at most 254 characters once normalised, ``password`` 8 to 1024 characters with the
composition rule and never trimmed, and no undeclared field (``role``,
``confirmPassword``). The endpoint-level scenarios are in
``tests/integration/account/test_registration_submit.py``.
"""

from typing import Any

import pytest
from pydantic import ValidationError

from app.modules.account.schemas import (
    RegistrationAcceptedData,
    RegistrationRequest,
    RegistrationVerificationRequest,
)

VALID: dict[str, Any] = {"name": "王小明", "email": "user@example.com", "password": "Secret123"}
SPACED = " Secret123 "
SEVEN_CHARACTERS = "Secre12"
LOWER_ONLY = "abcdefgh"


def _errors(**overrides: Any) -> list[tuple[str, str]]:
    """Return ``(field, type)`` for every error of a request with ``overrides`` applied."""
    with pytest.raises(ValidationError) as excinfo:
        RegistrationRequest.model_validate({**VALID, **overrides})
    return [(".".join(str(p) for p in e["loc"]), e["type"]) for e in excinfo.value.errors()]


def test_a_valid_request_is_trimmed_and_the_email_normalised() -> None:
    request = RegistrationRequest.model_validate(
        {"name": "  王小明  ", "email": " User@Example.com ", "password": "Secret123"}
    )

    assert request.name == "王小明"
    assert request.email == "user@example.com"
    assert request.password == VALID["password"]


def test_the_password_is_not_trimmed() -> None:
    request = RegistrationRequest.model_validate({**VALID, "password": SPACED})

    assert request.password == SPACED


@pytest.mark.parametrize("missing", ["name", "email", "password"])
def test_every_field_is_required(missing: str) -> None:
    body = {k: v for k, v in VALID.items() if k != missing}

    with pytest.raises(ValidationError) as excinfo:
        RegistrationRequest.model_validate(body)

    assert [(e["loc"], e["type"]) for e in excinfo.value.errors()] == [((missing,), "missing")]


def test_a_name_of_only_spaces_counts_as_empty() -> None:
    assert _errors(name="   ") == [("name", "string_too_short")]


def test_a_name_of_100_characters_is_accepted_and_101_is_refused() -> None:
    assert RegistrationRequest.model_validate({**VALID, "name": "名" * 100}).name == "名" * 100
    assert _errors(name="名" * 101) == [("name", "string_too_long")]


@pytest.mark.parametrize("email", ["a b@example.com", "no-at-sign", "@example.com", "a@", "a@@b"])
def test_an_email_without_the_shape_is_refused_with_email_shape(email: str) -> None:
    assert _errors(email=email) == [("email", "email_shape")]


def test_surrounding_spaces_do_not_affect_the_email_check() -> None:
    assert RegistrationRequest.model_validate({**VALID, "email": "  a@b  "}).email == "a@b"


def test_an_email_of_254_normalised_characters_is_accepted() -> None:
    email = "a" * 242 + "@example.com"

    assert len(email) == 254
    assert RegistrationRequest.model_validate({**VALID, "email": email.upper()}).email == email


def test_an_email_over_254_normalised_characters_is_refused_with_email_too_long() -> None:
    assert _errors(email="a" * 243 + "@example.com") == [("email", "email_too_long")]


def test_an_email_over_320_trimmed_characters_is_refused_by_length() -> None:
    assert _errors(email="a" * 309 + "@example.com") == [("email", "string_too_long")]


@pytest.mark.parametrize("password", ["abcdefgh", "ABCDEFG1", "abcdefg1", "Abcdefgh"])
def test_a_password_without_the_composition_is_refused_with_password_policy(password: str) -> None:
    assert _errors(password=password) == [("password", "password_policy")]


def test_a_password_of_7_characters_is_too_short_and_8_is_enough() -> None:
    assert _errors(password=SEVEN_CHARACTERS) == [("password", "string_too_short")]
    assert RegistrationRequest.model_validate({**VALID, "password": "Secret12"})


def test_a_password_of_1024_characters_is_accepted_and_1025_is_refused() -> None:
    longest = "Aa1" + "x" * 1021

    assert RegistrationRequest.model_validate({**VALID, "password": longest}).password == longest
    assert _errors(password=longest + "x") == [("password", "string_too_long")]


def test_several_fields_wrong_at_once_are_all_listed() -> None:
    assert _errors(name="", email="x", password=LOWER_ONLY) == [
        ("name", "string_too_short"),
        ("email", "email_shape"),
        ("password", "password_policy"),
    ]


@pytest.mark.parametrize("extra", [{"role": "super_admin"}, {"confirmPassword": "Secret123"}])
def test_role_and_confirm_password_are_undeclared_fields(extra: dict[str, str]) -> None:
    [(field, error_type)] = _errors(**extra)

    assert error_type == "extra_forbidden"
    assert field == next(iter(extra))


def test_the_custom_errors_do_not_echo_the_submitted_value() -> None:
    with pytest.raises(ValidationError) as excinfo:
        RegistrationRequest.model_validate({**VALID, "password": "CANARYlowercase"})

    [error] = excinfo.value.errors()
    assert "CANARY" not in error["msg"]


def test_the_accepted_data_carries_only_the_email() -> None:
    data = RegistrationAcceptedData(email="user@example.com")

    assert data.model_dump(mode="json") == {"email": "user@example.com"}


@pytest.mark.parametrize("token", ["x", "q" * 512, "not base64 !*"])
def test_a_verification_token_of_1_to_512_characters_of_any_kind_is_accepted(token: str) -> None:
    assert RegistrationVerificationRequest.model_validate({"token": token}).token == token


@pytest.mark.parametrize(
    ("token", "error_type"), [("", "string_too_short"), ("q" * 513, "string_too_long")]
)
def test_a_verification_token_outside_1_to_512_characters_is_refused(
    token: str, error_type: str
) -> None:
    with pytest.raises(ValidationError) as excinfo:
        RegistrationVerificationRequest.model_validate({"token": token})

    assert [e["type"] for e in excinfo.value.errors()] == [error_type]
