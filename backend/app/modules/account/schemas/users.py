"""Request and response schemas of user management (spec 06-01, ``api-contract.md``).

Every response lists its fields explicitly. ``ManagedUserData`` holds the ten fields a
system administrator sees of an account; the password hash, the Google link, the
credential version, the contact info, the avatar, the anonymisation time, the stored
stand-in name and Email of a deleted account and any set-password link are in no schema
here, so they cannot be returned (security-agent-rules S4). A deleted account shows its
deletion code instead of its name and Email. Query parameters are declared one by one on
the route, so an undeclared one is ignored (api-agent-rules A2); the shapes they share
live here.
"""

import uuid
from typing import Annotated, Literal

from pydantic import StringConstraints

from app.core.auth import SystemRole
from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.account.schemas.fields import DisplayName, NormalizedEmail

__all__ = [
    "DEFAULT_USER_LIST_SORT",
    "AccountChangeAction",
    "AccountChangeActorData",
    "AccountChangeData",
    "AccountChangeField",
    "AccountChangeFieldData",
    "AccountStatus",
    "AccountStatusChange",
    "AccountStatusUpdateRequest",
    "CreatedUserData",
    "ManagedUserData",
    "PasswordSetupMailData",
    "PasswordSetupMailRequest",
    "SetupMailDelivery",
    "UpdatedUserData",
    "UserCreateRequest",
    "UserListKeyword",
    "UserListSort",
    "UserUpdateRequest",
]

AccountStatus = Literal["active", "inactive", "deleted"]
"""An account's status as the API names it, for responses and the list filter.

Derived from ``users.is_active`` and ``users.anonymized_at``: ``deleted`` is an account
anonymised in place.
"""

AccountStatusChange = Literal["active", "inactive"]
"""The statuses a status change may ask for; deleting has its own operation."""

AccountChangeAction = Literal[
    "created",
    "updated",
    "deactivated",
    "activated",
    "roleChanged",
    "setupMailResent",
    "deleted",
]
"""The seven kinds of account change user management records."""

SetupMailDelivery = Literal["sent", "not_configured"]
"""What became of a set-password mail: sent, or this deployment has no mail service."""

AccountChangeField = Literal["name", "email", "role", "status"]
"""The account fields a change record can show; ``status`` is ``users.is_active``."""

UserListKeyword = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
"""The list keyword: 0 to 254 characters once surrounding whitespace is removed."""

UserListSort = Literal[
    "name.asc",
    "name.desc",
    "email.asc",
    "email.desc",
    "created_at.asc",
    "created_at.desc",
]
"""The column the list is ordered by, and its direction."""

DEFAULT_USER_LIST_SORT: UserListSort = "created_at.desc"
"""The newest account first."""


class ManagedUserData(ResponseModel):
    """One account as a system administrator sees it on the user management page.

    Attributes:
        id: The account ID.
        name: The display name, 1 to 100 characters; ``None`` once deleted.
        email: The full, normalised Email; ``None`` once deleted.
        role: The system role; a deleted account keeps the one it had.
        status: ``active``, ``inactive`` or ``deleted``.
        created_at: When the account was created (UTC).
        is_seeder: Whether this is the Seeder admin, who cannot be deactivated or demoted.
        password_setup_pending: No local password and no Google link: the account is
            still waiting for a set-password link. Always ``False`` once deleted.
        setup_mail_unsent: Waiting for a link, active, and this deployment has no mail
            service, so no set-password mail went out.
        deleted_code: The 6-character code a deleted account is shown by; ``None``
            unless deleted.
    """

    id: uuid.UUID
    name: str | None
    email: str | None
    role: SystemRole
    status: AccountStatus
    created_at: Timestamp
    is_seeder: bool
    password_setup_pending: bool
    setup_mail_unsent: bool
    deleted_code: str | None


class AccountChangeActorData(ResponseModel):
    """Who made a change.

    Exactly one of ``name`` and ``deleted_code`` is set.

    Attributes:
        id: The actor's account ID.
        name: The actor's current name; ``None`` once the actor was deleted.
        deleted_code: The deleted actor's code, as ``ManagedUserData`` shows it;
            ``None`` while the actor exists.
    """

    id: uuid.UUID
    name: str | None
    deleted_code: str | None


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
        changes: The fields it changed; empty for a resent set-password mail and for a
            deletion.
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
        status: The status the account should have; ``deleted`` is refused.
    """

    status: AccountStatusChange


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
