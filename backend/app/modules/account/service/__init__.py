"""Account service layer (system-design §元件清單, T11).

A package rather than one file because the services together exceed the 400-line
limit (B11); import-linter still treats ``app.modules.account.service`` as one layer.
Callers import from here, not from the submodules.
"""

from app.modules.account.service.actor_names import MAX_ACTOR_IDS, ActorName, actor_names
from app.modules.account.service.avatar_orphan_sweep import (
    AvatarOrphanSweepOutcome,
    AvatarOrphanSweepPolicy,
    AvatarOrphanSweepService,
)
from app.modules.account.service.avatar_reclaim import (
    AvatarReclaimOutcome,
    AvatarReclaimPolicy,
    AvatarReclaimService,
)
from app.modules.account.service.email_change import (
    EmailChangePolicy,
    EmailChangeService,
    get_email_change_service,
    require_email_change,
)
from app.modules.account.service.email_change_limit import (
    EMAIL_CHANGE_LIMIT,
    EmailChangeLimitService,
    WindowCounterStore,
    get_email_change_limit_service,
)
from app.modules.account.service.email_change_mail import EmailChangeMailComposer
from app.modules.account.service.email_change_verification import (
    EmailChangeVerificationService,
    EmailChangeVerified,
    get_email_change_verification_service,
)
from app.modules.account.service.errors import (
    AccountUpdateConflictError,
    CurrentPasswordInvalidError,
    EmailChangeCooldownError,
    EmailChangeLimitedError,
    EmailChangeNotFoundError,
    EmailChangeQueueUnavailableError,
    EmailChangeUnavailableError,
    EmailInUseError,
    GoogleAccountUnchangedError,
    GoogleChangeFailedError,
    GoogleFlowInvalidError,
    GoogleLinkFailedError,
    GoogleLoginRejectedError,
    GoogleUnavailableError,
    InvalidCredentialsError,
    LastAdminError,
    LinkUnusableError,
    LoginLockedError,
    ReauthLimitedError,
    RefreshConflictError,
    RegistrationQueueUnavailableError,
    RegistrationUnavailableError,
    SeederProtectedError,
    SessionExpiredError,
    SessionInvalidError,
    SetupMailFailedError,
    SetupNotPendingError,
    UserDeletedError,
    UserEmailExistsError,
    UserNotDeactivatedError,
)
from app.modules.account.service.google import (
    GoogleLoginService,
    get_google_login_service,
)
from app.modules.account.service.google_change import (
    GoogleAccountChangeService,
    GoogleChangeNotice,
    get_google_account_change_service,
)
from app.modules.account.service.google_flow import (
    CHANGE_STATE_PREFIX,
    GoogleAuthorization,
    GoogleFlowBinding,
    GoogleFlowResult,
    GoogleOidcFlow,
    display_email,
    get_google_oidc_flow,
    recorded_email,
)
from app.modules.account.service.google_link import (
    GoogleLinkService,
    get_google_link_service,
)
from app.modules.account.service.lockout import (
    LockoutTicket,
    LoginFailureStore,
    LoginLockoutPolicy,
    LoginLockoutService,
    create_login_failure_store,
    get_login_lockout_service,
)
from app.modules.account.service.login import (
    LoginOptionsService,
    PasswordLoginService,
    get_login_options_service,
    get_password_login_service,
)
from app.modules.account.service.member_accounts import (
    MAX_MEMBER_ACCOUNT_IDS,
    MemberAccount,
    member_account_by_email,
    member_accounts,
    search_member_accounts,
    usable_accounts,
)
from app.modules.account.service.notification_preferences import (
    NotificationPreferenceService,
    get_notification_preference_service,
)
from app.modules.account.service.password_change import (
    PasswordChangeService,
    get_password_change_service,
)
from app.modules.account.service.password_link import (
    PasswordLinkService,
    get_password_link_service,
)
from app.modules.account.service.password_reset import (
    PasswordResetPolicy,
    PasswordResetService,
    PendingResetMail,
    ResetRequestOutcome,
    get_password_reset_service,
)
from app.modules.account.service.password_reset_mail import PasswordResetMailComposer
from app.modules.account.service.password_setup_mail import (
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
)
from app.modules.account.service.profile import (
    ProfileService,
    get_profile_service,
    mask_email,
)
from app.modules.account.service.reauth_limit import (
    REAUTH_LIMIT_POLICY,
    ReauthLimitService,
    get_reauth_limit_service,
)
from app.modules.account.service.registration import (
    RegistrationPolicy,
    RegistrationService,
    get_registration_service,
    require_self_registration,
)
from app.modules.account.service.registration_mail import RegistrationMailComposer
from app.modules.account.service.seeder import (
    SeederCheck,
    SeederConflictError,
    SeederService,
)
from app.modules.account.service.session import (
    AccountPrincipalLoader,
    GoogleSignInSessions,
    IssuedSession,
    SessionPolicy,
    SessionRevocation,
    SessionService,
    SourceInfo,
    get_session_service,
    session_data,
)
from app.modules.account.service.user_admin import UserAdminService, get_user_admin_service
from app.modules.account.service.user_deletion import (
    UserDeletionService,
    get_user_deletion_service,
    new_deletion_code,
)
from app.modules.account.service.user_directory import (
    UserDirectoryService,
    get_user_directory_service,
    managed_user_data,
    password_setup_pending,
)
from app.modules.account.service.user_invitation import (
    UserInvitationService,
    get_user_invitation_service,
)

__all__ = [
    "GoogleAccountChangeService",
    "GoogleChangeNotice",
    "get_google_account_change_service",
    "CHANGE_STATE_PREFIX",
    "EMAIL_CHANGE_LIMIT",
    "MAX_ACTOR_IDS",
    "MAX_MEMBER_ACCOUNT_IDS",
    "REAUTH_LIMIT_POLICY",
    "AccountPrincipalLoader",
    "ActorName",
    "AccountUpdateConflictError",
    "AvatarOrphanSweepOutcome",
    "AvatarOrphanSweepPolicy",
    "AvatarOrphanSweepService",
    "AvatarReclaimOutcome",
    "AvatarReclaimPolicy",
    "AvatarReclaimService",
    "CurrentPasswordInvalidError",
    "EmailChangeCooldownError",
    "EmailChangeLimitService",
    "EmailChangeLimitedError",
    "EmailChangeMailComposer",
    "EmailChangeNotFoundError",
    "EmailChangePolicy",
    "EmailChangeQueueUnavailableError",
    "EmailChangeService",
    "EmailChangeUnavailableError",
    "EmailChangeVerificationService",
    "EmailChangeVerified",
    "EmailInUseError",
    "GoogleAuthorization",
    "GoogleFlowBinding",
    "GoogleFlowInvalidError",
    "GoogleFlowResult",
    "GoogleAccountUnchangedError",
    "GoogleChangeFailedError",
    "GoogleLinkFailedError",
    "GoogleLinkService",
    "GoogleLoginRejectedError",
    "GoogleLoginService",
    "GoogleOidcFlow",
    "GoogleSignInSessions",
    "GoogleUnavailableError",
    "InvalidCredentialsError",
    "IssuedSession",
    "LastAdminError",
    "LinkUnusableError",
    "LockoutTicket",
    "LoginFailureStore",
    "LoginLockedError",
    "LoginLockoutPolicy",
    "LoginLockoutService",
    "LoginOptionsService",
    "MemberAccount",
    "NotificationPreferenceService",
    "PasswordChangeService",
    "PasswordLinkService",
    "PasswordLoginService",
    "PasswordResetMailComposer",
    "PasswordResetPolicy",
    "PasswordResetService",
    "PasswordSetupMailComposer",
    "PasswordSetupPolicy",
    "PendingResetMail",
    "ProfileService",
    "ReauthLimitService",
    "ReauthLimitedError",
    "RefreshConflictError",
    "RegistrationMailComposer",
    "RegistrationPolicy",
    "RegistrationQueueUnavailableError",
    "RegistrationService",
    "RegistrationUnavailableError",
    "ResetRequestOutcome",
    "SeederCheck",
    "SeederConflictError",
    "SeederProtectedError",
    "SeederService",
    "SessionExpiredError",
    "SessionInvalidError",
    "SessionPolicy",
    "SessionRevocation",
    "SessionService",
    "SetupMailFailedError",
    "SetupNotPendingError",
    "SourceInfo",
    "UserAdminService",
    "UserDeletedError",
    "UserDeletionService",
    "UserDirectoryService",
    "UserEmailExistsError",
    "UserInvitationService",
    "UserNotDeactivatedError",
    "WindowCounterStore",
    "actor_names",
    "member_account_by_email",
    "member_accounts",
    "search_member_accounts",
    "usable_accounts",
    "create_login_failure_store",
    "display_email",
    "recorded_email",
    "get_email_change_limit_service",
    "get_email_change_service",
    "get_email_change_verification_service",
    "get_google_link_service",
    "get_google_login_service",
    "get_google_oidc_flow",
    "get_login_lockout_service",
    "get_login_options_service",
    "get_notification_preference_service",
    "get_password_change_service",
    "get_password_link_service",
    "get_password_login_service",
    "get_password_reset_service",
    "get_profile_service",
    "get_reauth_limit_service",
    "get_registration_service",
    "get_session_service",
    "get_user_admin_service",
    "get_user_deletion_service",
    "get_user_directory_service",
    "get_user_invitation_service",
    "managed_user_data",
    "mask_email",
    "new_deletion_code",
    "password_setup_pending",
    "require_email_change",
    "require_self_registration",
    "session_data",
]
