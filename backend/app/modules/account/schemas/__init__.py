"""Request and response schemas of the account module (``api-contract.md``).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.account.schemas`` as one layer. Callers import
from here, not from the submodules.

Requests accept camelCase only and refuse undeclared fields (``RequestModel``). Every
response lists its fields explicitly: password hashes, the Google ``sub``, the
credential version, the Seeder flag and session identifiers are not in any schema, so
they cannot be returned (security-agent-rules S4). Session tokens travel only in
cookies; a one-time password link travels in the request body and is never echoed back.
"""

from app.modules.account.schemas.auth import (
    PASSWORD_LINK_PURPOSES,
    EmailChangeVerificationRequest,
    GoogleAuthorizationData,
    GoogleSessionRequest,
    LoginOptionsData,
    LoginRequest,
    PasswordLinkCheckData,
    PasswordLinkCheckRequest,
    PasswordLinkPurpose,
    PasswordLinkRedemptionData,
    PasswordLinkRedemptionRequest,
    PasswordResetAcceptedData,
    PasswordResetRequest,
    RefreshRequest,
    RegistrationAcceptedData,
    RegistrationRequest,
    RegistrationVerificationRequest,
    SessionData,
    SessionUserData,
)
from app.modules.account.schemas.fields import DisplayName
from app.modules.account.schemas.profile import (
    AvatarFields,
    EmailChangeRequest,
    EmailChangeResendRequest,
    GoogleLinkAuthorizationRequest,
    GoogleLinkRequest,
    NotificationPreferenceItem,
    NotificationPreferencesData,
    NotificationPreferencesUpdateRequest,
    PasswordUpdateRequest,
    PendingEmailChangeData,
    ProfileData,
    ProfileUpdateRequest,
)
from app.modules.account.schemas.users import (
    AccountChangeAction,
    AccountChangeActorData,
    AccountChangeData,
    AccountChangeField,
    AccountChangeFieldData,
    AccountStatus,
    AccountStatusUpdateRequest,
    CreatedUserData,
    ManagedUserData,
    PasswordSetupMailData,
    PasswordSetupMailRequest,
    SetupMailDelivery,
    UpdatedUserData,
    UserCreateRequest,
    UserListKeyword,
    UserUpdateRequest,
)

__all__ = [
    "PASSWORD_LINK_PURPOSES",
    "AccountChangeAction",
    "AccountChangeActorData",
    "AccountChangeData",
    "AccountChangeField",
    "AccountChangeFieldData",
    "AccountStatus",
    "AccountStatusUpdateRequest",
    "AvatarFields",
    "CreatedUserData",
    "DisplayName",
    "EmailChangeRequest",
    "EmailChangeResendRequest",
    "EmailChangeVerificationRequest",
    "GoogleAuthorizationData",
    "GoogleLinkAuthorizationRequest",
    "GoogleLinkRequest",
    "GoogleSessionRequest",
    "LoginOptionsData",
    "LoginRequest",
    "ManagedUserData",
    "NotificationPreferenceItem",
    "NotificationPreferencesData",
    "NotificationPreferencesUpdateRequest",
    "PasswordLinkCheckData",
    "PasswordLinkCheckRequest",
    "PasswordLinkPurpose",
    "PasswordLinkRedemptionData",
    "PasswordLinkRedemptionRequest",
    "PasswordResetAcceptedData",
    "PasswordResetRequest",
    "PasswordSetupMailData",
    "PasswordSetupMailRequest",
    "PasswordUpdateRequest",
    "PendingEmailChangeData",
    "ProfileData",
    "ProfileUpdateRequest",
    "RefreshRequest",
    "RegistrationAcceptedData",
    "RegistrationRequest",
    "RegistrationVerificationRequest",
    "SessionData",
    "SessionUserData",
    "SetupMailDelivery",
    "UpdatedUserData",
    "UserCreateRequest",
    "UserListKeyword",
    "UserUpdateRequest",
]
