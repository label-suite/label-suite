"""Request and response schemas of user management (spec 06-01, ``api-contract.md``).

Every response lists its fields explicitly. ``ManagedUserData`` holds the nine fields a
system administrator sees of an account; the password hash, the Google link, the
credential version, the contact info, the avatar, the anonymisation time and any
set-password link are in no schema here, so they cannot be returned (security-agent-rules
S4). Query parameters are declared one by one on the route, so an undeclared one is
ignored (api-agent-rules A2); the shapes they share live here.
"""

import uuid
from typing import Annotated, Literal

from pydantic import StringConstraints

from app.core.auth import SystemRole
from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.account.schemas.fields import DisplayName, NormalizedEmail

__all__ = [
    "AccountChangeAction",
    "AccountChangeActorData",
    "AccountChangeData",
    "AccountChangeField",
    "AccountChangeFieldData",
    "AccountStatus",
    "AccountStatusUpdateRequest",
    "CreatedUserData",
    "ManagedUserData",
    "PasswordSetupMailData",
    "PasswordSetupMailRequest",
    "SetupMailDelivery",
    "UpdatedUserData",
    "UserCreateRequest",
    "UserListKeyword",
    "UserUpdateRequest",
]

AccountStatus = Literal["active", "inactive"]
"""An account's status as the API names it; stored as ``users.is_active``."""

AccountChangeAction = Literal[
    "created", "updated", "deactivated", "activated", "roleChanged", "setupMailResent"
]
"""The six kinds of account change user management records."""

SetupMailDelivery = Literal["sent", "not_configured"]
"""What became of a set-password mail: sent, or this deployment has no mail service."""

AccountChangeField = Literal["name", "email", "role", "status"]
"""The account fields a change record can show; ``status`` is ``users.is_active``."""

UserListKeyword = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
"""The list keyword: 0 to 254 characters once surrounding whitespace is removed."""


class ManagedUserData(ResponseModel):
    """One account as a system administrator sees it on the user management page.

    Attributes:
        id: The account ID.
        name: The display name, 1 to 100 characters.
        email: The full, normalised Email.
        role: The system role.
        status: ``active`` or ``inactive``.
        created_at: When the account was created (UTC).
        is_seeder: Whether this is the Seeder admin, who cannot be deactivated or demoted.
        password_setup_pending: No local password and no Google link: the account is
            still waiting for a set-password link.
        setup_mail_unsent: Waiting for a link, active, and this deployment has no mail
            service, so no set-password mail went out.
    """

    id: uuid.UUID
    name: str
    email: str
    role: SystemRole
    status: AccountStatus
    created_at: Timestamp
    is_seeder: bool
    password_setup_pending: bool
    setup_mail_unsent: bool


class AccountChangeActorData(ResponseModel):
    """Who made a change.

    Attributes:
        id: The actor's account ID.
        name: The actor's current name; an anonymised actor shows the anonymised name.
    """

    id: uuid.UUID
    name: str


class AccountChangeFieldData(ResponseModel):
    """One field a change touched.

    Attributes:
        field: Which field.
        before: The value before the change; ``None`` for a new account or when removed.
        after: The value after the change; ``None`` when removed.
        before_removed: Whether a personal value stood before and has been cleared.
        after_removed: Whether a personal value stood after and has been cleared.
    """

    field: AccountChangeField
    before: str | None
    after: str | None
    before_removed: bool
    after_removed: bool


class AccountChangeData(ResponseModel):
    """One recorded change of an account; never its request ID, actor role or details.

    Attributes:
        id: The record ID, a database ``bigint`` sent as a string.
        occurred_at: When the change happened (UTC).
        action: The kind of change.
        actor: Who made it; ``None`` is kept for future system events.
        changes: The fields it changed; empty for a resent set-password mail.
    """

    id: str
    occurred_at: Timestamp
    action: AccountChangeAction
    actor: AccountChangeActorData | None
    changes: list[AccountChangeFieldData]


class UserUpdateRequest(RequestModel):
    """The edit form: all three fields are always sent.

    The account status, the Seeder flag and any other field fail with
    ``extra_forbidden``: status has its own operation and the Seeder flag none.

    Attributes:
        name: ``DisplayName``: 1 to 100 characters once trimmed; stored trimmed.
        email: ``NormalizedEmail``: stored normalised; the same Email as now is no change.
        role: The system role.
    """

    name: DisplayName
    email: NormalizedEmail
    role: SystemRole


class AccountStatusUpdateRequest(RequestModel):
    """Deactivating or activating an account.

    Attributes:
        status: The status the account should have.
    """

    status: AccountStatus


class UpdatedUserData(ResponseModel):
    """The account after an edit or a status change.

    Attributes:
        user: The account as saved.
        this_device_signed_out: The caller changed their own Email or deactivated
            themselves: this device's sign-in cookies were cleared with the response.
    """

    user: ManagedUserData
    this_device_signed_out: bool


class UserCreateRequest(RequestModel):
    """The new-account form: all three fields are required; there is no default role.

    The account status (always active), a password, the Seeder flag and any other field
    fail with ``extra_forbidden``.

    Attributes:
        name: ``DisplayName``: 1 to 100 characters once trimmed; stored trimmed.
        email: ``NormalizedEmail``: stored and returned normalised.
        role: The system role.
    """

    name: DisplayName
    email: NormalizedEmail
    role: SystemRole


class CreatedUserData(ResponseModel):
    """A new account and what became of its set-password mail; never the link.

    Attributes:
        user: The new account: active and waiting for a password.
        setup_mail: ``sent``, or ``not_configured`` when this deployment has no mail
            service and the link went to the server's log.
    """

    user: ManagedUserData
    setup_mail: SetupMailDelivery


class PasswordSetupMailRequest(RequestModel):
    """Resending a set-password mail: always the empty object ``{}``."""


class PasswordSetupMailData(ResponseModel):
    """What became of a resent set-password mail; never the link.

    Attributes:
        setup_mail: ``sent``, or ``not_configured`` when the new link went to the
            server's log.
    """

    setup_mail: SetupMailDelivery
