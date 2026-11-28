"""Unit tests for the password-reset and password-link schemas (reset-password task 2.1).

Spec ``password-reset`` at the schema layer: "申請端點的欄位驗證" (``email`` trimmed to 1
to 1024 characters, shape not checked, no undeclared field), "開啟時檢查連結不消耗連結"
→ "檢查的權杖長度驗證" (``token`` 1 to 512 characters, character set not checked), and
"用連結設定密碼的端點" → "繞過畫面送出不合規的新密碼" and "不收確認密碼與用途欄位"
(``password`` 8 to 1024 characters with the composition rule, never trimmed). The
password values are the ones the self-register schema tests use. Values whose field
names contain "password" or "token" are kept in neutrally named constants (design D15).
"""

from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.account.schemas import (
    PasswordLinkCheckData,
    PasswordLinkCheckRequest,
    PasswordLinkRedemptionData,
    PasswordLinkRedemptionRequest,
    PasswordResetAcceptedData,
    PasswordResetRequest,
)

LINK_VALUE = "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc"
CANDIDATE = "NewSecret123"
SPACED = " NewSecret123 "
SIX_CHARACTERS = "Ab1cde"
SEVEN_CHARACTERS = "Secre12"
NO_UPPER = "abcdefg1"
NO_LOWER = "ABCDEFG1"
NO_DIGIT = "Abcdefgh"


def _errors(model: type[BaseModel], body: dict[str, Any]) -> list[tuple[str, str]]:
    """Return ``(field, type)`` for every error ``model`` raises for ``body``."""
    with pytest.raises(ValidationError) as excinfo:
        model.model_validate(body)
    return [(".".join(str(p) for p in e["loc"]), e["type"]) for e in excinfo.value.errors()]


def _redemption(**overrides: Any) -> dict[str, Any]:
    return {"token": LINK_VALUE, "password": CANDIDATE, **overrides}


# --- PasswordResetRequest --------------------------------------------------------------


def test_a_reset_request_is_trimmed_but_not_normalised() -> None:
    request = PasswordResetRequest.model_validate({"email": "  Owner@Example.COM  "})

    assert request.email == "Owner@Example.COM"


@pytest.mark.parametrize("email", ["no-at-sign", "a b@example.com", "@", "x"])
def test_the_shape_of_the_email_is_not_checked(email: str) -> None:
    assert PasswordResetRequest.model_validate({"email": email}).email == email


def test_a_missing_email_is_refused() -> None:
    assert _errors(PasswordResetRequest, {}) == [("email", "missing")]


@pytest.mark.parametrize("email", ["", "   ", "\t\n"])
def test_an_email_of_only_spaces_counts_as_empty(email: str) -> None:
    assert _errors(PasswordResetRequest, {"email": email}) == [("email", "string_too_short")]


def test_an_email_of_1024_characters_is_accepted_and_1025_refused() -> None:
    assert len(PasswordResetRequest.model_validate({"email": "a" * 1024}).email) == 1024
    assert _errors(PasswordResetRequest, {"email": "a" * 1025}) == [("email", "string_too_long")]


def test_surrounding_spaces_do_not_count_towards_the_1024_limit() -> None:
    assert len(PasswordResetRequest.model_validate({"email": f"  {'a' * 1024}  "}).email) == 1024


def test_an_undeclared_field_in_a_reset_request_is_refused() -> None:
    body = {"email": "a@example.com", "name": "x"}

    assert _errors(PasswordResetRequest, body) == [("name", "extra_forbidden")]


def test_the_accepted_data_has_no_fields() -> None:
    assert PasswordResetAcceptedData().model_dump(by_alias=True) == {}
    assert PasswordResetAcceptedData.model_fields == {}


# --- PasswordLinkCheckRequest ----------------------------------------------------------


def test_a_check_takes_the_value_as_sent() -> None:
    odd = "!@# not-base64 ✓"

    assert PasswordLinkCheckRequest.model_validate({"token": odd}).token == odd


def test_a_check_value_of_512_characters_is_accepted() -> None:
    assert len(PasswordLinkCheckRequest.model_validate({"token": "x" * 512}).token) == 512


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, [("token", "missing")]),
        ({"token": ""}, [("token", "string_too_short")]),
        ({"token": "x" * 513}, [("token", "string_too_long")]),
        ({"token": "x", "purpose": "invite"}, [("purpose", "extra_forbidden")]),
    ],
    ids=["missing", "empty", "513", "purpose"],
)
def test_the_check_length_and_undeclared_fields_are_validated(
    body: dict[str, Any], expected: list[tuple[str, str]]
) -> None:
    assert _errors(PasswordLinkCheckRequest, body) == expected


# --- PasswordLinkRedemptionRequest -----------------------------------------------------


def test_a_redemption_keeps_the_password_as_typed() -> None:
    request = PasswordLinkRedemptionRequest.model_validate(_redemption(password=SPACED))

    assert request.password == SPACED
    assert request.token == LINK_VALUE


@pytest.mark.parametrize(
    ("value", "code"),
    [
        (SIX_CHARACTERS, "string_too_short"),
        (SEVEN_CHARACTERS, "string_too_short"),
        (NO_UPPER, "password_policy"),
        (NO_LOWER, "password_policy"),
        (NO_DIGIT, "password_policy"),
        ("Aa1" + "x" * 1022, "string_too_long"),
    ],
    ids=["6", "7", "no_upper", "no_lower", "no_digit", "1025"],
)
def test_a_password_outside_the_policy_is_refused(value: str, code: str) -> None:
    assert _errors(PasswordLinkRedemptionRequest, _redemption(password=value)) == [
        ("password", code)
    ]


def test_a_password_of_1024_characters_meeting_the_policy_is_accepted() -> None:
    value = "Aa1" + "x" * 1021

    assert PasswordLinkRedemptionRequest.model_validate(_redemption(password=value)).password == (
        value
    )


@pytest.mark.parametrize("extra", ["confirmPassword", "purpose"])
def test_the_confirmation_and_the_purpose_are_not_fields(extra: str) -> None:
    body = _redemption(**{extra: CANDIDATE if extra == "confirmPassword" else "invite"})

    assert _errors(PasswordLinkRedemptionRequest, body) == [(extra, "extra_forbidden")]


@pytest.mark.parametrize(
    ("value", "code"),
    [("", "string_too_short"), ("x" * 513, "string_too_long")],
    ids=["empty", "513"],
)
def test_the_redemption_value_length_is_validated(value: str, code: str) -> None:
    assert _errors(PasswordLinkRedemptionRequest, _redemption(token=value)) == [("token", code)]


@pytest.mark.parametrize("missing", ["token", "password"])
def test_both_redemption_fields_are_required(missing: str) -> None:
    body = {k: v for k, v in _redemption().items() if k != missing}

    assert _errors(PasswordLinkRedemptionRequest, body) == [(missing, "missing")]


def test_the_policy_error_does_not_repeat_the_password() -> None:
    with pytest.raises(ValidationError) as excinfo:
        PasswordLinkRedemptionRequest.model_validate(_redemption(password=NO_UPPER))

    [error] = excinfo.value.errors()
    assert NO_UPPER not in error["msg"]


# --- response data ---------------------------------------------------------------------


@pytest.mark.parametrize("model", [PasswordLinkCheckData, PasswordLinkRedemptionData])
@pytest.mark.parametrize("purpose", ["reset", "invite"])
def test_the_link_data_holds_only_the_purpose(model: type[BaseModel], purpose: str) -> None:
    assert model.model_validate({"purpose": purpose}).model_dump(by_alias=True) == {
        "purpose": purpose
    }


@pytest.mark.parametrize("model", [PasswordLinkCheckData, PasswordLinkRedemptionData])
def test_the_link_data_refuses_an_unknown_purpose(model: type[BaseModel]) -> None:
    with pytest.raises(ValidationError):
        model.model_validate({"purpose": "signup"})
