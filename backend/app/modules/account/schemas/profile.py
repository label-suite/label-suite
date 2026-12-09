"""Request and response schemas of the signed-in caller's profile settings (spec 01-04).

No schema here carries an account or session identifier: every operation works on the
caller taken from ``grant.principal``. ``ProfileData`` lists its fields explicitly and
holds only a masked Email, so the full Email, the password hash, the Google ``sub`` and
the credential version cannot be returned (security-agent-rules S4).
"""

from collections import Counter
from typing import Annotated, Literal

from pydantic import Field, StrictBool, field_validator
from pydantic_core import PydanticCustomError

from app.core.notification_events import NotificationEventKey, configurable_events
from app.core.schemas import RequestModel, ResponseModel
from app.modules.account.schemas.fields import (
    CurrentPassword,
    DisplayName,
    NewPassword,
    NormalizedEmail,
    check_password_policy,
)

__all__ = [
    "AvatarFields",
    "EmailChangeRequest",
    "EmailChangeResendRequest",
    "GoogleLinkAuthorizationRequest",
    "GoogleLinkChangeAuthorizationRequest",
    "GoogleLinkChangeRequest",
    "GoogleLinkRequest",
    "NotificationPreferenceItem",
    "NotificationPreferencesData",
    "NotificationPreferencesUpdateRequest",
    "PasswordUpdateRequest",
    "PendingEmailChangeData",
    "ProfileData",
    "ProfileUpdateRequest",
]


class ProfileUpdateRequest(RequestModel):
    """Changing the caller's name and contact info; both are always sent.

    Any other field, such as ``email``, ``role`` or ``isActive``, fails with
    ``extra_forbidden``, so nothing else about the account can change here.

    Attributes:
        name: ``DisplayName``: 1 to 100 characters once trimmed; stored trimmed.
        contact_info: 0 to 255 characters, stored as typed: not trimmed, no format
            check (spec 01-04 Q4).
    """

    name: DisplayName
    contact_info: Annotated[str, Field(max_length=255)]


class AvatarFields(ProfileUpdateRequest):
    """Text fields of an avatar change, with the same validation as a JSON profile update."""

    avatar_action: Literal["replace", "remove"]


class PasswordUpdateRequest(RequestModel):
    """Changing the caller's password, or setting a first one.

    The confirmation password is not a field: both entries are compared on the screen,
    so sending ``confirmPassword`` fails with ``extra_forbidden``. The custom error
    message never repeats the password.

    Attributes:
        current_password: Omitted or ``null`` allowed; when given, 1 to 1024 characters
            as typed. Required and checked only when the account has a local password.
        new_password: 8 to 1024 characters with an upper-case letter, a lower-case
            letter and a digit (``password_policy``); taken as typed, never trimmed.
    """

    current_password: CurrentPassword | None = None
    new_password: NewPassword

    @field_validator("new_password", mode="after")
    @classmethod
    def _password_with_composition(cls, value: str) -> str:
        return check_password_policy(value)


class NotificationPreferenceItem(RequestModel):
    """One event's two switches; the same shape in the request and the response.

    A request model, so a request accepts camelCase only; the service builds response
    rows with ``model_validate`` and the camelCase keys.

    Attributes:
        event_key: A configurable event key of the registry.
        in_app_enabled: Whether the event is delivered in the app; JSON booleans only.
        email_enabled: Whether the event is delivered by email; JSON booleans only,
            whether or not this deployment has a mail service.
    """

    event_key: NotificationEventKey
    in_app_enabled: StrictBool
    email_enabled: StrictBool


class NotificationPreferencesData(ResponseModel):
    """``data`` of reading or saving the notification preferences.

    Attributes:
        events: One row per configurable event, in registry order; no account
            identifier.
    """

    events: list[NotificationPreferenceItem]


class NotificationPreferencesUpdateRequest(RequestModel):
    """Saving the whole set of notification preferences at once.

    Attributes:
        events: Every configurable event exactly once, in any order; a missing,
            repeated or unknown key fails with ``notification_events`` on ``events``.
    """

    events: list[NotificationPreferenceItem]

    @field_validator("events", mode="after")
    @classmethod
    def _every_configurable_event_once(
        cls, value: list[NotificationPreferenceItem]
    ) -> list[NotificationPreferenceItem]:
        if Counter(item.event_key for item in value) != Counter(configurable_events()):
            raise PydanticCustomError(
                "notification_events", "List every configurable event exactly once"
            )
        return value


class GoogleLinkAuthorizationRequest(RequestModel):
    """Starting to link a Google account from the profile.

    Attributes:
        current_password: Omitted or ``null`` allowed; when given, 1 to 1024 characters
            as typed, the same type as ``PasswordUpdateRequest.current_password``.
            Required and checked only when the account has a local password.
    """

    current_password: CurrentPassword | None = None


class GoogleLinkRequest(RequestModel):
    """Finishing a link with what Google sent back to the callback page.

    Attributes:
        code: The authorisation code, passed on as received.
        state: Must equal the ``state`` in the flow cookie, ``link.`` prefix included.
    """

    code: Annotated[str, Field(min_length=1, max_length=2048)]
    state: Annotated[str, Field(min_length=1, max_length=512)]


class GoogleLinkChangeAuthorizationRequest(RequestModel):
    """Starting to change the linked Google account from the profile.

    Attributes:
        current_password: Required, 1 to 1024 characters as typed, the same type as
            ``PasswordUpdateRequest.current_password``; a change is only open to an
            account with a local password.
    """

    current_password: CurrentPassword


class GoogleLinkChangeRequest(RequestModel):
    """Finishing a change with what Google sent back to the callback page.

    Attributes:
        code: The authorisation code, passed on as received.
        state: Must equal the ``state`` in the flow cookie, ``change.`` prefix included.
    """

    code: Annotated[str, Field(min_length=1, max_length=2048)]
    state: Annotated[str, Field(min_length=1, max_length=512)]


class EmailChangeRequest(RequestModel):
    """Asking to change the caller's Email to ``new_email``.

    No account identifier is a field, so sending one fails with ``extra_forbidden``.

    Attributes:
        new_email: The new Email under the same rule as at registration; holds the
            normalised value after validation.
        current_password: Checked only when the account has a local password; omitted
            or ``null`` otherwise. When sent, 1 to 1024 characters, never trimmed.
    """

    new_email: NormalizedEmail
    current_password: CurrentPassword | None = None


class EmailChangeResendRequest(RequestModel):
    """The body of a resend: always the empty object ``{}``."""


class PendingEmailChangeData(ResponseModel):
    """The caller's own pending Email change, as answered by submitting or resending.

    Holds neither the link token, its hash nor its expiry.

    Attributes:
        email: The pending new Email in full, normalised; only ever the caller's own.
        resend_available_in_seconds: Whole seconds until a resend is allowed, 0 to 60.
    """

    email: str
    resend_available_in_seconds: Annotated[int, Field(ge=0, le=60)]


class ProfileData(ResponseModel):
    """``data`` of reading or changing the caller's profile.

    Attributes:
        name: The display name, stored trimmed.
        contact_info: The contact info as stored; ``""`` when empty, never ``null``.
        avatar_url: Authenticated URL of the current avatar, or None.
        masked_email: The Email with most of its local part hidden (``mask_email``).
        has_password: Whether the account has a local password.
        google_linked: Whether a Google account is linked.
        google_email: The linked Google account's Email as last recorded; ``None`` when
            not linked or not recorded yet.
        pending_email_change: The caller's own pending Email change that has not
            expired; ``None`` when there is none, it expired, was used or was cancelled.
        email_change_available: Whether this deployment can mail a verification link,
            so the caller may change the Email; the pending change is answered either way.
        can_edit: Whether the caller's system role has ``account.profile.edit`` on; the
            screen locks the four sections with it. A save and a read of the matrix are
            separate checks, so this never replaces the refusal of a write.
    """

    name: str
    contact_info: str
    masked_email: str
    has_password: bool
    google_linked: bool
    google_email: str | None
    pending_email_change: PendingEmailChangeData | None
    email_change_available: bool
    avatar_url: str | None
    can_edit: bool
