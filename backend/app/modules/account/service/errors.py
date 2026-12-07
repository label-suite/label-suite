"""The account module's errors; codes and statuses follow ``api-contract.md``.

None of them carries a parameter: no response says which account, session or reason
was involved (spec 01-05 §不能通行的登入狀態不說明原因).
"""

from app.core.errors import AppError

__all__ = [
    "AccountUpdateConflictError",
    "AvatarRequestTooLargeError",
    "CurrentPasswordInvalidError",
    "EmailChangeCooldownError",
    "EmailChangeLimitedError",
    "EmailChangeNotFoundError",
    "EmailChangeQueueUnavailableError",
    "EmailChangeUnavailableError",
    "EmailInUseError",
    "GoogleFlowInvalidError",
    "GoogleLinkFailedError",
    "GoogleLoginRejectedError",
    "GoogleUnavailableError",
    "InvalidCredentialsError",
    "LastAdminError",
    "LinkUnusableError",
    "LoginLockedError",
    "ReauthLimitedError",
    "RefreshConflictError",
    "RegistrationQueueUnavailableError",
    "RegistrationUnavailableError",
    "SeederProtectedError",
    "SessionExpiredError",
    "SessionInvalidError",
    "SetupMailFailedError",
    "SetupNotPendingError",
    "UserDeletedError",
    "UserEmailExistsError",
    "UserNotDeactivatedError",
]


class AvatarRequestTooLargeError(AppError):
    """The complete avatar request exceeded the multipart transport limit."""

    status_code = 413
    code = "ACCOUNT_AVATAR_REQUEST_TOO_LARGE"
    message_key = "account.avatar_request_too_large"


class InvalidCredentialsError(AppError):
    """``401``: no such account, wrong password, inactive, anonymised or no local password."""

    status_code = 401
    code = "ACCOUNT_INVALID_CREDENTIALS"
    message_key = "account.invalid_credentials"


class LoginLockedError(AppError):
    """``429``: too many Email-and-password sign-ins from this Email and address.

    The same answer whether or not the Email has an account; it carries no count, time
    or address.
    """

    status_code = 429
    code = "ACCOUNT_LOGIN_LOCKED"
    message_key = "account.login_locked"


class SessionExpiredError(AppError):
    """``401``: the session passed the 90-day or the 7-day limit."""

    status_code = 401
    code = "ACCOUNT_SESSION_EXPIRED"
    message_key = "account.session_expired"


class SessionInvalidError(AppError):
    """``401``: a refresh cookie was sent but cannot be used, for any other reason."""

    status_code = 401
    code = "ACCOUNT_SESSION_INVALID"
    message_key = "account.session_invalid"


class RefreshConflictError(AppError):
    """``409``: the same refresh token was used a third time within the grace period."""

    status_code = 409
    code = "ACCOUNT_REFRESH_CONFLICT"
    message_key = "account.refresh_conflict"


class GoogleLoginRejectedError(AppError):
    """``401``: no usable account for this Google account; one code for every reason."""

    status_code = 401
    code = "ACCOUNT_GOOGLE_REJECTED"
    message_key = "account.google_rejected"


class GoogleFlowInvalidError(AppError):
    """``400``: the Google sign-in flow did not verify (cookie, state or Google's answer)."""

    status_code = 400
    code = "ACCOUNT_GOOGLE_FLOW_INVALID"
    message_key = "account.google_flow_invalid"


class GoogleUnavailableError(AppError):
    """``409``: this deployment has no Google sign-in configured."""

    status_code = 409
    code = "ACCOUNT_GOOGLE_UNAVAILABLE"
    message_key = "account.google_unavailable"


class RegistrationUnavailableError(AppError):
    """``409``: this deployment has no mail service, so self-registration is closed."""

    status_code = 409
    code = "ACCOUNT_REGISTRATION_UNAVAILABLE"
    message_key = "account.registration_unavailable"


class RegistrationQueueUnavailableError(AppError):
    """``503``: the mail queue could not take the mail; the submission was withdrawn."""

    status_code = 503
    code = "ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE"
    message_key = "account.registration_queue_unavailable"


class LinkUnusableError(AppError):
    """``400``: a one-time link cannot be used; one code for every reason.

    Shared by the registration link and the password links (reset and invitee). Unknown,
    malformed, expired, used or invalidated; for a registration link also an Email that
    already has an account, for a password link also an account that is disabled or
    anonymised. The answer never says which.
    """

    status_code = 400
    code = "ACCOUNT_LINK_UNUSABLE"
    message_key = "account.link_unusable"


class CurrentPasswordInvalidError(AppError):
    """``400``: the account has a local password and the current password is missing or wrong.

    Not ``401``, so the frontend never mistakes it for an ended session. It never goes
    through the sign-in lockout and never locks the account (spec 01-04 Q15).
    """

    status_code = 400
    code = "ACCOUNT_CURRENT_PASSWORD_INVALID"
    message_key = "account.current_password_invalid"


class ReauthLimitedError(AppError):
    """``429``: this session got the current password wrong ten times within 30 minutes.

    Carries no count, time or ``Retry-After``; other sessions and new sign-ins are not
    affected (spec 01-04 Q38).
    """

    status_code = 429
    code = "ACCOUNT_REAUTH_LIMITED"
    message_key = "account.reauth_limited"


class EmailChangeLimitedError(AppError):
    """``429``: this account already changed its Email five times within the hour.

    Submitting and resending count together, in a fixed one-hour window from the first;
    carries no count, time or ``Retry-After`` (spec 01-04 Q47).
    """

    status_code = 429
    code = "ACCOUNT_EMAIL_CHANGE_LIMITED"
    message_key = "account.email_change_limited"


class EmailChangeUnavailableError(AppError):
    """``409``: this deployment cannot mail a verification link, so the Email stays.

    Raised before anything is written or counted when no mail service is configured, and
    after the pending change is put back when the queue itself reports none (spec 01-04
    Q22, Q43).
    """

    status_code = 409
    code = "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE"
    message_key = "account.email_change_unavailable"


class EmailInUseError(AppError):
    """``409``: the new Email is the caller's own or already an account's Email.

    Says nothing about which account; another account's pending change or an unfinished
    registration does not count (spec 01-04 Q41, Q51).
    """

    status_code = 409
    code = "ACCOUNT_EMAIL_IN_USE"
    message_key = "account.email_in_use"


class EmailChangeCooldownError(AppError):
    """``429``: the last verification mail went out under 60 seconds ago.

    Carries neither the remaining seconds nor ``Retry-After``; the profile tells them.
    """

    status_code = 429
    code = "ACCOUNT_EMAIL_CHANGE_COOLDOWN"
    message_key = "account.email_change_cooldown"


class EmailChangeNotFoundError(AppError):
    """``404``: the caller has no pending Email change that is still usable."""

    status_code = 404
    code = "ACCOUNT_EMAIL_CHANGE_NOT_FOUND"
    message_key = "account.email_change_not_found"


class EmailChangeQueueUnavailableError(AppError):
    """``503``: the verification mail could not be queued; the pending change is put back."""

    status_code = 503
    code = "ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"
    message_key = "account.email_change_queue_unavailable"


class AccountUpdateConflictError(AppError):
    """``409``: another request changed the account between this one's read and its write.

    The conditional ``UPDATE`` matched no row; nothing was written. The message is the
    retryable "not responding" sentence (spec 01-04 Q40); it never triggers a refresh.
    """

    status_code = 409
    code = "ACCOUNT_UPDATE_CONFLICT"
    message_key = "account.update_conflict"


class GoogleChangeFailedError(AppError):
    """``400``: changing the linked Google account did not happen; one code for all.

    The flow does not verify, is not a change flow or not this session's, Google
    refuses, the Google account is linked to another account, or the caller has no
    Google link or no local password. The answer never says which, nor whom the Google
    account belongs to (spec 01-04 第 16 條, Q58).
    """

    status_code = 400
    code = "ACCOUNT_GOOGLE_CHANGE_FAILED"
    message_key = "account.google_change_failed"


class GoogleAccountUnchangedError(AppError):
    """``409``: Google verified the Google account that is already linked; nothing changed.

    Nothing is written, no record is kept and no mail is sent (spec 01-04 第 15 條).
    """

    status_code = 409
    code = "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED"
    message_key = "account.google_account_unchanged"


class GoogleLinkFailedError(AppError):
    """``400``: linking a Google account from the profile did not happen; one code for all.

    The account is already linked, the flow does not verify or is not this session's,
    Google refuses, or the Google account is linked to another account. The answer never
    says which, nor whom the Google account belongs to (spec 01-04 Q20, Q27).
    """

    status_code = 400
    code = "ACCOUNT_GOOGLE_LINK_FAILED"
    message_key = "account.google_link_failed"


class UserEmailExistsError(AppError):
    """``409``: user management cannot use an Email another account already holds.

    Compared after normalisation, so a different case counts; inactive and anonymised
    accounts count too. Says nothing about which account (spec 06-01 S26).
    """

    status_code = 409
    code = "ACCOUNT_USER_EMAIL_EXISTS"
    message_key = "account.user_email_exists"


class SeederProtectedError(AppError):
    """``409``: the Seeder admin cannot be deactivated, demoted or deleted (06-01 S33, S38)."""

    status_code = 409
    code = "ACCOUNT_SEEDER_PROTECTED"
    message_key = "account.seeder_protected"


class LastAdminError(AppError):
    """``409``: the change would leave the platform without an active system administrator.

    Raised for a deactivation or a demotion alike (spec 06-01 S34, S40, S41).
    """

    status_code = 409
    code = "ACCOUNT_LAST_ADMIN"
    message_key = "account.last_admin"


class SetupMailFailedError(AppError):
    """``503``: a mail service is configured but the set-password mail did not go out.

    The provider refused, timed out or could not be reached, on the one attempt made;
    nothing was written (spec 06-01 S27, S47).
    """

    status_code = 503
    code = "ACCOUNT_SETUP_MAIL_FAILED"
    message_key = "account.setup_mail_failed"


class SetupNotPendingError(AppError):
    """``409``: the account is not waiting for a set-password link, so none is resent.

    It has a local password or a Google link, is inactive, or changed while the mail was
    being sent; nothing was written (spec 06-01 §重發設定密碼信, clarification Q2, Q5).
    """

    status_code = 409
    code = "ACCOUNT_SETUP_NOT_PENDING"
    message_key = "account.setup_not_pending"


class UserNotDeactivatedError(AppError):
    """``409``: only an inactive account can be deleted (spec 06-01 S66, S68).

    Includes an account reactivated by another administrator after the confirmation
    opened; nothing was written.
    """

    status_code = 409
    code = "ACCOUNT_USER_NOT_DEACTIVATED"
    message_key = "account.user_not_deactivated"


class UserDeletedError(AppError):
    """``409``: the account was deleted, so it cannot be edited, (de)activated or resent to.

    Checked before any value is compared; nothing was written (spec 06-01 S72, S78-S80).
    """

    status_code = 409
    code = "ACCOUNT_USER_DELETED"
    message_key = "account.user_deleted"
