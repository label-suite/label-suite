"""Unit tests for the shared ``NormalizedEmail`` field type (email-change task 2.1).

``NormalizedEmail`` is the Email rule of ``RegistrationRequest`` taken out into
``schemas/fields.py`` so changing the Email can use the same one (system-design §元件清單
Schema 列; api-contract §createEmailChange Request). Taking it out must not change
registration: the error codes, the ``errors[].field`` the envelope reports, the
normalised value and the request's JSON schema all stay as they were.
"""

from typing import Any

import pytest
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, TypeAdapter, ValidationError

from app.core.errors import validation_error_details
from app.modules.account.schemas import RegistrationRequest
from app.modules.account.schemas.fields import NormalizedEmail

VALID: dict[str, Any] = {"name": "王小明", "email": "user@example.com", "password": "Secret123"}
LONGEST = "a" * 242 + "@example.com"  # 254 characters

REFUSED = [
    ("", "string_too_short"),
    ("   ", "string_too_short"),
    ("a" * 309 + "@example.com", "string_too_long"),
    ("a" * 243 + "@example.com", "email_too_long"),
    ("a b@example.com", "email_shape"),
    ("no-at-sign", "email_shape"),
    ("@example.com", "email_shape"),
    ("a@", "email_shape"),
    ("a@@b", "email_shape"),
]
ACCEPTED = [
    (" User@Example.com ", "user@example.com"),
    ("  a@b  ", "a@b"),
    (LONGEST.upper(), LONGEST),
    ("ＵＳＥＲ@example.com", "user@example.com"),
]


def _registration_details(email: str) -> list[tuple[str, str, str]]:
    """Return ``(location, field, code)`` as the envelope reports them for a registration."""
    with pytest.raises(ValidationError) as excinfo:
        RegistrationRequest.model_validate({**VALID, "email": email})
    errors = [{**error, "loc": ("body", *error["loc"])} for error in excinfo.value.errors()]
    details = validation_error_details(RequestValidationError(errors))
    return [(detail.location, detail.field, detail.code) for detail in details]


@pytest.mark.parametrize(("email", "code"), REFUSED)
def test_registration_reports_the_same_code_and_field_for_a_refused_email(
    email: str, code: str
) -> None:
    assert _registration_details(email) == [("body", "email", code)]


@pytest.mark.parametrize(("email", "code"), REFUSED)
def test_the_shared_type_refuses_with_the_same_code(email: str, code: str) -> None:
    with pytest.raises(ValidationError) as excinfo:
        TypeAdapter(NormalizedEmail).validate_python(email)

    assert [error["type"] for error in excinfo.value.errors()] == [code]


@pytest.mark.parametrize(("email", "normalised"), ACCEPTED)
def test_registration_and_the_shared_type_hold_the_same_normalised_value(
    email: str, normalised: str
) -> None:
    assert RegistrationRequest.model_validate({**VALID, "email": email}).email == normalised
    assert TypeAdapter(NormalizedEmail).validate_python(email) == normalised


def test_the_custom_errors_do_not_echo_the_submitted_value() -> None:
    with pytest.raises(ValidationError) as excinfo:
        TypeAdapter(NormalizedEmail).validate_python("CANARY value@example.com")

    [error] = excinfo.value.errors()
    assert "CANARY" not in error["msg"]


def test_registration_declares_its_email_with_the_shared_type() -> None:
    class UsesTheSharedType(BaseModel):
        email: NormalizedEmail

    assert RegistrationRequest.model_fields["email"].metadata == (
        UsesTheSharedType.model_fields["email"].metadata
    )


def test_the_registration_email_schema_is_unchanged() -> None:
    schema = RegistrationRequest.model_json_schema()

    assert schema["properties"]["email"] == {
        "maxLength": 320,
        "minLength": 1,
        "title": "Email",
        "type": "string",
    }
