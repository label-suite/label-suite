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
from app.core.schemas import ResponseModel, Timestamp

__all__ = [
    "AccountChangeAction",
    "AccountChangeActorData",
    "AccountChangeData",
    "AccountChangeField",
    "AccountChangeFieldData",
    "AccountStatus",
    "ManagedUserData",
    "UserListKeyword",
]

AccountStatus = Literal["active", "inactive"]
"""An account's status as the API names it; stored as ``users.is_active``."""

AccountChangeAction = Literal[
    "created", "updated", "deactivated", "activated", "roleChanged", "setupMailResent"
]
"""The six kinds of account change user management records."""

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
        before: The value before the change; ``None`` for a new account.
        after: The value after the change.
    """

    field: AccountChangeField
    before: str | None
    after: str | None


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
