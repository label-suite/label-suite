"""Request and response schemas of the account module (``api-contract.md``).

Requests accept camelCase only and refuse undeclared fields (``RequestModel``). The
only account data any response carries is ``SessionUserData``: the caller's own ``id``,
``name``, ``email`` and ``role``. Password hashes, the Google link, the credential
version, the Seeder flag and session identifiers are not in any schema, so they cannot
be returned (security-agent-rules S4). Session tokens travel only in cookies; a one-time
password link travels in the request body and is never echoed back.
"""

from typing import Annotated, Literal, get_args

from pydantic import Field, StringConstraints, field_validator
from pydantic_core import PydanticCustomError

from app.core.auth import SystemRole
from app.core.email_identity import EmailTooLongError, email_has_valid_shape, normalize_email
from app.core.passwords import MAX_PASSWORD_LENGTH, password_meets_policy
from app.core.schemas import RequestModel, ResponseModel

__all__ = [
    "PASSWORD_LINK_PURPOSES",
    "GoogleAuthorizationData",
    "GoogleSessionRequest",
    "LoginOptionsData",
    "LoginRequest",
    "PasswordLinkCheckData",
    "PasswordLinkCheckRequest",
    "PasswordLinkPurpose",
    "PasswordLinkRedemptionData",
    "PasswordLinkRedemptionRequest",
    "PasswordResetAcceptedData",
    "PasswordResetRequest",
    "RefreshRequest",
    "RegistrationAcceptedData",
    "RegistrationRequest",
    "RegistrationVerificationRequest",
    "SessionData",
    "SessionUserData",
]

PasswordLinkPurpose = Literal["reset", "invite"]
"""What a one-time password link is for: a password reset or an invitation (spec 01-03)."""

PASSWORD_LINK_PURPOSES: tuple[PasswordLinkPurpose, ...] = get_args(PasswordLinkPurpose)
"""Allowed values of ``account_password_token.purpose``, taken from ``PasswordLinkPurpose``.

The model's ``ck_account_password_token_purpose_allowed`` constraint is built from this
tuple; the migration writes the same values as literals, so changing them needs a new
migration.
"""


def _check_password_policy(value: str) -> str:
    """Raise ``password_policy`` unless ``value`` has an upper, a lower and a digit."""
    if not password_meets_policy(value):
        raise PydanticCustomError(
            "password_policy",
            "Password needs an upper-case letter, a lower-case letter and a digit",
        )
    return value


class LoginRequest(RequestModel):
    """Email-and-password sign-in.

    Attributes:
        email: 1 to 320 characters once surrounding whitespace is removed; the format
            is not checked (spec 01-01 §資料欄位).
        password: 1 to 1024 characters, taken as typed: not trimmed, no composition
            rule (spec 01-01 Q8).
    """

    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=320)]
    password: Annotated[str, Field(min_length=1, max_length=1024)]


class RefreshRequest(RequestModel):
    """The body of a refresh: always the empty object ``{}``."""


class GoogleSessionRequest(RequestModel):
    """Completing Google sign-in with what Google sent back to the frontend.

    Attributes:
        code: The authorisation code, passed on as received.
        state: Must equal the ``state`` in the flow cookie.
    """

    code: Annotated[str, Field(min_length=1, max_length=2048)]
    state: Annotated[str, Field(min_length=1, max_length=512)]


class RegistrationRequest(RequestModel):
    """A self-registration submission.

    The confirmation password and any role are not fields, so sending them fails with
    ``extra_forbidden``. The custom error messages never repeat the submitted value.

    Attributes:
        name: 1 to 100 characters once surrounding whitespace is removed; stored trimmed.
        email: 1 to 320 characters once trimmed, matching the shared shape rule
            (``email_shape``) and at most 254 characters once normalised
            (``email_too_long``); holds the normalised value after validation.
        password: 8 to 1024 characters with an upper-case letter, a lower-case letter
            and a digit (``password_policy``); taken as typed, never trimmed.
    """

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=320)]
    password: Annotated[str, Field(min_length=8, max_length=MAX_PASSWORD_LENGTH)]

    @field_validator("email", mode="after")
    @classmethod
    def _normalised_email_with_shape(cls, value: str) -> str:
        try:
            normalised = normalize_email(value)
        except EmailTooLongError:
            raise PydanticCustomError(
                "email_too_long", "Email must be at most 254 characters once normalised"
            ) from None
        if not email_has_valid_shape(normalised):
            raise PydanticCustomError("email_shape", "Email must look like name@domain")
        return normalised

    @field_validator("password", mode="after")
    @classmethod
    def _password_with_composition(cls, value: str) -> str:
        return _check_password_policy(value)


class RegistrationVerificationRequest(RequestModel):
    """Using a registration link from the verification mail.

    Attributes:
        token: The token from the link, 1 to 512 characters; the character set is not
            checked, so a mangled link gets the same "link unusable" answer as an
            unknown one.
    """

    token: Annotated[str, Field(min_length=1, max_length=512)]


class PasswordResetRequest(RequestModel):
    """A password-reset request from the forgot-password page.

    The shape of the Email is not checked, so any value of the right length gets the
    same answer (spec 01-03); the service normalises it.

    Attributes:
        email: 1 to 1024 characters once surrounding whitespace is removed; stored
            trimmed, not yet normalised.
    """

    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1024)]


class PasswordResetAcceptedData(ResponseModel):
    """``data`` of an accepted password-reset request: always the empty object.

    Nothing says whether the Email has an account, whether the request was counted or
    whether a mail was queued.
    """


class PasswordLinkCheckRequest(RequestModel):
    """Checking a one-time password link when the set-password page opens.

    Attributes:
        token: The value from the link, 1 to 512 characters; the character set is not
            checked, so a mangled link gets the same "link unusable" answer as an
            unknown one.
    """

    token: Annotated[str, Field(min_length=1, max_length=512)]


class PasswordLinkCheckData(ResponseModel):
    """``data`` of a usable link check.

    Attributes:
        purpose: What the link is for; the page picks its texts from it.
    """

    purpose: PasswordLinkPurpose


class PasswordLinkRedemptionRequest(RequestModel):
    """Setting a password with a one-time password link.

    The confirmation password and the purpose are not fields, so sending them fails
    with ``extra_forbidden``. The custom error message never repeats the password.

    Attributes:
        token: The value from the link, 1 to 512 characters; the character set is not
            checked.
        password: 8 to 1024 characters with an upper-case letter, a lower-case letter
            and a digit (``password_policy``); taken as typed, never trimmed.
    """

    token: Annotated[str, Field(min_length=1, max_length=512)]
    password: Annotated[str, Field(min_length=8, max_length=MAX_PASSWORD_LENGTH)]

    @field_validator("password", mode="after")
    @classmethod
    def _password_with_composition(cls, value: str) -> str:
        return _check_password_policy(value)


class PasswordLinkRedemptionData(ResponseModel):
    """``data`` of a successful redemption.

    Attributes:
        purpose: What the used link was for; the page picks its success texts from it.
    """

    purpose: PasswordLinkPurpose


class RegistrationAcceptedData(ResponseModel):
    """``data`` of an accepted registration; the same for every Email.

    Attributes:
        email: The normalised Email the caller submitted. Nothing says whether it
            already has an account.
    """

    email: str


class SessionUserData(ResponseModel):
    """The signed-in account, as shown by the landing page.

    Attributes:
        id: The account ID.
        name: The display name.
        email: The stored, normalised Email.
        role: The system role read from the database for this request; display only.
    """

    id: str
    name: str
    email: str
    role: SystemRole


class SessionData(ResponseModel):
    """``data`` of the sign-in, refresh and current-session responses."""

    user: SessionUserData


class LoginOptionsData(ResponseModel):
    """What the sign-in page offers on this deployment.

    Attributes:
        self_registration_enabled: Whether a mail service is configured.
        google_enabled: Whether all three Google settings are set.
    """

    self_registration_enabled: bool
    google_enabled: bool


class GoogleAuthorizationData(ResponseModel):
    """The Google authorisation URL the browser navigates to.

    Attributes:
        authorization_url: Includes ``state``, ``nonce``, the S256 PKCE challenge and
            ``redirect_uri``; the verifier stays in the flow cookie.
    """

    authorization_url: str
