"""Data access of the account module (backend-agent-rules B1, B4, B5).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.account.repository`` as one layer. Callers
import from here, not from the submodules; ``account_lock`` is the one exception, not
exported here, because only the account write gate may lock an account's row.

Repositories only read and write through SQLAlchemy and never commit: the service that
owns the transaction does.
"""

from app.modules.account.repository.account_changes import (
    ACCOUNT_CHANGE_ACTIONS,
    AccountChangeRepository,
    AccountChangeRow,
)
from app.modules.account.repository.avatar_orphan_sweeps import AvatarOrphanSweepRepository
from app.modules.account.repository.avatar_reclaims import (
    AsyncAvatarReclaimRepository,
    AvatarReclaimCursor,
    AvatarReclaimRepository,
)
from app.modules.account.repository.deletion_requests import UserDeletionRequestRepository
from app.modules.account.repository.email_changes import (
    EmailChangeRequestRepository,
    EmailChangeSnapshot,
)
from app.modules.account.repository.locked_account import (
    Credentials,
    ForeignRowError,
    ForgedAccountLockError,
    LockedAccount,
    StaleAccountLockError,
    ensure_held,
    ensure_owned,
)
from app.modules.account.repository.managed_users import (
    AnonymizedValues,
    ManagedUserRepository,
    UserFilters,
)
from app.modules.account.repository.notification_preferences import (
    NotificationPreferenceRepository,
)
from app.modules.account.repository.passwords import (
    PasswordResetRequestRepository,
    PasswordTokenRepository,
)
from app.modules.account.repository.registration import RegistrationRequestRepository
from app.modules.account.repository.sessions import (
    AccountSessionRepository,
    RefreshTokenRepository,
)
from app.modules.account.repository.users import (
    MemberRow,
    UserNameRow,
    UserRepository,
    usable_account_ids,
)

__all__ = [
    "ACCOUNT_CHANGE_ACTIONS",
    "AccountChangeRepository",
    "AccountChangeRow",
    "AccountSessionRepository",
    "AnonymizedValues",
    "AsyncAvatarReclaimRepository",
    "AvatarOrphanSweepRepository",
    "AvatarReclaimCursor",
    "AvatarReclaimRepository",
    "Credentials",
    "EmailChangeRequestRepository",
    "EmailChangeSnapshot",
    "ForeignRowError",
    "ForgedAccountLockError",
    "LockedAccount",
    "ManagedUserRepository",
    "MemberRow",
    "usable_account_ids",
    "NotificationPreferenceRepository",
    "PasswordResetRequestRepository",
    "PasswordTokenRepository",
    "RefreshTokenRepository",
    "RegistrationRequestRepository",
    "StaleAccountLockError",
    "UserDeletionRequestRepository",
    "UserFilters",
    "UserNameRow",
    "UserRepository",
    "ensure_held",
    "ensure_owned",
]
