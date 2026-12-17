"""Unit tests for ``Accept-Language`` resolution, the message catalog and AppError.

Covers the language-selection rules of spec ``response-localization``'s first
requirement and the "all languages rejected" decision behind its ``406``.
"""

import json
from pathlib import Path

import pytest

from app.core.auth import AuthenticationRequiredError
from app.core.authz import PermissionDeniedError
from app.core.csrf import CsrfFailedError
from app.core.errors import AppError, DatabaseUnavailableError, NotAcceptableError, NotFoundError
from app.core.i18n import (
    DEFAULT_LOCALE,
    SUPPORTED_LOCALES,
    MessageCatalog,
    MessageCatalogError,
    resolve_locale,
)
from app.modules.account.service import (
    GoogleFlowInvalidError,
    GoogleLoginRejectedError,
    GoogleUnavailableError,
    InvalidCredentialsError,
    LastAdminError,
    LinkUnusableError,
    RefreshConflictError,
    RegistrationQueueUnavailableError,
    RegistrationUnavailableError,
    SeederProtectedError,
    SessionExpiredError,
    SessionInvalidError,
    SetupMailFailedError,
    SetupNotPendingError,
    UserEmailExistsError,
)
from app.modules.admin.service import (
    RoleMatrixConflictError,
    RoleMatrixInvalidError,
    RoleMatrixStoredInvalidError,
)
from app.modules.task.errors import (
    TaskCreateAccountMismatchError,
    TaskCreateConflictError,
    TaskCreateInvalidError,
    TaskCreateRequestTooLargeError,
    TaskDeleteForbiddenError,
    TaskNotDraftError,
)

# --- resolve_locale -------------------------------------------------------------------


@pytest.mark.parametrize("header", [None, "", "   "])
def test_missing_accept_language_defaults_to_english(header: str | None) -> None:
    assert resolve_locale(header) == "en"


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("en", "en"),
        ("zh-TW", "zh-TW"),
        ("zh-TW;q=0.5, en;q=0.9", "en"),
        ("en;q=0.5, zh-TW;q=0.9", "zh-TW"),
        ("en;q=0.8, zh-TW;q=0.8", "en"),
        ("en, zh-TW", "en"),
        ("fr, en;q=0.5", "en"),
        ("fr;q=1, de;q=0.9, zh-TW;q=0.1", "zh-TW"),
        ("fr, *;q=0.1", "en"),
        ("*", "en"),
        ("zh", "zh-TW"),
        ("zh-Hant", "zh-TW"),
        ("ZH-tw", "zh-TW"),
        ("zh-hant", "zh-TW"),
        ("EN", "en"),
        ("en-US", "en"),
        ("en ; q=0.7", "en"),
    ],
)
def test_resolve_locale_picks_the_highest_q_supported_language(header: str, expected: str) -> None:
    assert resolve_locale(header) == expected


def test_wildcard_skips_an_explicitly_rejected_default() -> None:
    assert resolve_locale("en;q=0, *;q=0.5") == "zh-TW"


def test_q_zero_rejects_only_that_language() -> None:
    assert resolve_locale("en;q=0, zh-TW;q=0.3") == "zh-TW"


@pytest.mark.parametrize("header", ["fr", "fr, de;q=0.5", "zh-CN"])
def test_only_unsupported_languages_are_rejected_with_406(header: str) -> None:
    with pytest.raises(NotAcceptableError) as excinfo:
        resolve_locale(header)

    assert excinfo.value.status_code == 406
    assert excinfo.value.code == "NOT_ACCEPTABLE"


@pytest.mark.parametrize(
    "header",
    [
        "zh-TW;q=0, en;q=0, *;q=0",
        "zh-TW;q=0, en;q=0",
        "*;q=0",
        "en;q=0.000",
        "fr, *;q=0",
    ],
)
def test_all_languages_refused_with_q_zero_is_rejected(header: str) -> None:
    with pytest.raises(NotAcceptableError):
        resolve_locale(header)


@pytest.mark.parametrize("header", ["en;q=abc", "en;q=2", "en;q=-1", ";q=0.5"])
def test_malformed_entries_are_ignored(header: str) -> None:
    with pytest.raises(NotAcceptableError):
        resolve_locale(header)


def test_malformed_entry_does_not_hide_a_valid_one() -> None:
    assert resolve_locale("en;q=abc, zh-TW;q=0.2") == "zh-TW"


def test_supported_locales_and_default() -> None:
    assert SUPPORTED_LOCALES == ("en", "zh-TW")
    assert DEFAULT_LOCALE == "en"


# --- MessageCatalog -------------------------------------------------------------------

EXPECTED_MESSAGES = {
    "common.ok": ("成功", "Success"),
    "common.not_found": ("找不到指定的資源", "The requested resource was not found."),
    "common.method_not_allowed": ("不支援這個操作", "This operation is not supported."),
    "common.not_acceptable": ("不支援所要求的語言", "The requested language is not supported."),
    "common.validation_failed": (
        "輸入資料有誤，請檢查標示的欄位",
        "Some fields are invalid. Please check the highlighted fields.",
    ),
    "common.internal_error": (
        "系統發生錯誤，請稍後再試",
        "Something went wrong. Please try again later.",
    ),
    "common.database_unavailable": (
        "資料庫暫時無法連線，請稍後再試",
        "The database is temporarily unavailable. Please try again later.",
    ),
    # login-auth-guard tasks 3.2 and 3.3: neither sentence says why the request failed.
    "common.auth_required": ("請先登入", "Please sign in first."),
    "common.csrf_failed": (
        "無法確認這個請求，請重新整理頁面後再試",
        "This request could not be verified. Please reload the page and try again.",
    ),
    # authz-steps-3-4 task 2.2: one fixed sentence that names no key, role or step.
    "common.permission_denied": (
        "你沒有執行這個操作的權限",
        "You do not have permission to perform this action.",
    ),
    # login-auth-guard task 4.2; the sentences shown on screen follow design D7.
    "account.invalid_credentials": ("帳號或密碼錯誤，請再試一次", "Invalid email or password"),
    # login-state-security 2.4: no count, time left or account detail beyond the fixed 30.
    "account.login_locked": (
        "登入嘗試次數過多，請 30 分鐘後再試",
        "Too many sign-in attempts. Try again in 30 minutes.",
    ),
    "account.session_expired": ("登入已過期，請重新登入", "Session expired, please sign in again"),
    "account.session_invalid": ("驗證失敗，請重新登入", "Authentication failed, please sign in"),
    "account.refresh_conflict": (
        "登入狀態正在更新，請稍後再試",
        "Your session is being renewed. Please try again shortly.",
    ),
    # login-auth-guard task 4.3.
    "account.google_rejected": (
        "無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。",
        "You can't sign in with this Google account. "
        "If you need an account, ask an administrator to invite you.",
    ),
    "account.google_flow_invalid": (
        "Google 登入沒有完成，請再試一次",
        "Google sign-in did not complete. Please try again.",
    ),
    "account.google_unavailable": (
        "這個平台沒有開放 Google 登入",
        "Google sign-in is not available on this platform.",
    ),
    # self-register task 3.1; the sentences follow design D5 (01-02 Q18 for the 503).
    "account.registration_unavailable": ("目前不開放自行註冊", "Self-registration is closed"),
    "account.registration_queue_unavailable": (
        "平台暫時沒有回應，請稍後再試。",
        "The platform is not responding. Please try again later.",
    ),
    "account.link_unusable": (
        "連結無法使用，請重新申請",
        "This link can no longer be used. Please request a new one.",
    ),
    # profile-settings task 4.1; the sentences follow api-contract §共用約定 (01-04 Q38).
    "account.current_password_invalid": ("現有密碼錯誤", "Current password is incorrect"),
    "account.email_change_limited": (
        "變更電子郵件的次數過多，請 1 小時後再試",
        "Too many email change requests. Try again in an hour.",
    ),
    "account.email_change_unavailable": (
        "目前不開放自行變更 Email",
        "Changing your own email is not available.",
    ),
    "account.email_in_use": (
        "這個電子郵件已被使用，請換一個",
        "This email is already in use. Try a different one.",
    ),
    "account.email_change_cooldown": (
        "請稍候再重新寄送驗證信",
        "Please wait before resending the verification email.",
    ),
    "account.email_change_not_found": (
        "沒有待驗證的 Email 變更",
        "There is no pending email change.",
    ),
    "account.email_change_queue_unavailable": (
        "平台暫時沒有回應，請稍後再試。",
        "The platform is not responding. Please try again later.",
    ),
    "account.reauth_limited": (
        "嘗試次數過多，請 30 分鐘後再試",
        "Too many attempts. Try again in 30 minutes.",
    ),
    # profile-settings task 7.3; the same sentence as the banner (01-04 G-59).
    "account.google_link_failed": (
        "沒有連結 Google 帳號，請再試一次",
        "Your Google account was not linked. Please try again.",
    ),
    # google-account-change task 3.2; the same sentences as spec 01-04 第 15、16 條.
    "account.google_change_failed": (
        "沒有更換 Google 帳號，請再試一次",
        "Your Google account was not changed. Please try again.",
    ),
    "account.google_account_unchanged": (
        "沒有更換 Google 帳號，你選的是目前連結的帳號",
        "Your Google account was not changed. You chose the account that's already linked.",
    ),
    "account.avatar_request_too_large": (
        "頭像上傳請求過大。",
        "The avatar upload request is too large.",
    ),
    # profile-settings task 5.2; the retryable sentence of 01-04 Q40.
    "account.update_conflict": (
        "平台暫時沒有回應，請稍後再試。",
        "The platform is not responding. Please try again later.",
    ),
    # user-management task 3.1; the approved ER-01, ER-09 and ER-12 (06-01, design D8).
    "account.user_email_exists": ("Email 已存在", "Email already exists"),
    "account.seeder_protected": (
        "Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。",
        "The Seeder admin is the first system administrator, created when the platform was"
        " deployed, so the platform always has an administrator.",
    ),
    "account.last_admin": (
        "平台至少要保留一位啟用中的系統管理員。",
        "The platform must keep at least one active system administrator.",
    ),
    # user-management tasks 4.2 and 4.3; the approved ER-02 and ER-05.
    "account.setup_mail_failed": ("設定密碼信寄送失敗", "Set-password email could not be sent"),
    "account.setup_not_pending": (
        "無法重發設定密碼信",
        "The password setup email cannot be resent",
    ),
    # account-deletion task 3.1; the approved strings of api-contract §共用約定.
    "account.user_not_deactivated": (
        "帳號未停用，無法刪除",
        "This account isn't deactivated, so it can't be deleted",
    ),
    "account.user_deleted": ("帳號已刪除", "Account deleted"),
    "admin.role_matrix_invalid": ("部分權限設定不合法。", "Some permission settings are invalid."),
    "admin.role_matrix_conflict": (
        "版本衝突，請重新載入最新設定",
        "Version conflict. Reload latest settings",
    ),
    "admin.role_matrix_stored_invalid": (
        "已儲存的權限設定有問題，整份無法顯示",
        "The saved permission settings are invalid and cannot be shown",
    ),
    "task.create_account_mismatch": (
        "你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。",
        "You switched accounts in another tab, so the task wasn't created. Reload and try "
        "again with the current account.",
    ),
    "task.create_conflict": (
        "這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，"
        "請先到任務列表確認。",
        "This creation was already submitted with different content, so no new task was "
        "created. The earlier submission may have created a task. Check the task list first.",
    ),
    "task.create_invalid": (
        "建立任務的內容沒有通過檢查。",
        "The task content didn't pass the checks.",
    ),
    "task.create_request_too_large": (
        "建立任務的請求太大。",
        "The task creation request is too large.",
    ),
    "task.delete_forbidden": ("無權限刪除任務", "No permission to delete this task"),
    "task.not_draft": (
        "任務已不是草稿，無法進行這項操作。",
        "This task is no longer a draft, so this can't be done.",
    ),
    "task.settings_conflict": (
        "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。",
        "This section was updated while you were editing, so your changes weren't saved.",
    ),
    "task.settings_invalid": ("設定內容沒有通過檢查。", "The settings didn't pass the checks."),
    "task.settings_request_too_large": (
        "送出的設定超過大小上限。",
        "The settings sent are larger than allowed.",
    ),
    "task.settings_reset_unconfirmed": (
        "這次儲存會重設其他設定，確認之後才能儲存。",
        "This save resets other settings, so it needs your confirmation first.",
    ),
    "task.guideline_locked": (
        "這個任務的標記說明已不能編輯。",
        "This task's guideline can no longer be edited.",
    ),
    "task.isolation_off_unconfirmed": (
        "關掉資料隔離要先確認，這次的變更沒有儲存。",
        "Turning off data isolation needs your confirmation first, so your changes weren't saved.",
    ),
    "task.member_invalid": ("成員資料沒有通過檢查。", "The member details didn't pass the checks."),
    "task.member_duplicate": (
        "這個人已經是這個任務的這個角色，或已經被邀請過。",
        "This person already has this role in the task or has already been invited to it.",
    ),
    "task.member_account_unavailable": (
        "這個帳號目前無法加入任務。",
        "This account can't be added to the task right now.",
    ),
    "task.last_leader": (
        "最後一位專案負責人不能停用或移除。",
        "The last project leader can't be disabled or removed.",
    ),
    "task.member_invitation_unavailable": (
        "這個平台沒有設定寄信服務，無法寄送邀請。",
        "This platform has no mail service set up, so invitations can't be sent.",
    ),
    "task.member_invitation_not_sent": (
        "邀請沒有寄出，請稍後再試。",
        "The invitation wasn't sent. Try again later.",
    ),
}


@pytest.mark.parametrize(("key", "texts"), EXPECTED_MESSAGES.items())
def test_bundled_catalog_uses_the_contract_strings(key: str, texts: tuple[str, str]) -> None:
    catalog = MessageCatalog.load()

    assert catalog.translate(key, "zh-TW") == texts[0]
    assert catalog.translate(key, "en") == texts[1]


def test_bundled_catalog_has_exactly_the_contract_keys() -> None:
    catalog = MessageCatalog.load()

    assert catalog.keys() == frozenset(EXPECTED_MESSAGES)


def test_every_app_error_message_key_exists_in_the_catalog() -> None:
    catalog = MessageCatalog.load()

    for error in (
        NotFoundError(),
        NotAcceptableError(),
        DatabaseUnavailableError(),
        AuthenticationRequiredError(),
        CsrfFailedError(),
        PermissionDeniedError(),
        InvalidCredentialsError(),
        SessionExpiredError(),
        SessionInvalidError(),
        RefreshConflictError(),
        GoogleLoginRejectedError(),
        GoogleFlowInvalidError(),
        GoogleUnavailableError(),
        RegistrationUnavailableError(),
        RegistrationQueueUnavailableError(),
        LinkUnusableError(),
        UserEmailExistsError(),
        SeederProtectedError(),
        LastAdminError(),
        SetupMailFailedError(),
        SetupNotPendingError(),
        RoleMatrixInvalidError(),
        RoleMatrixConflictError(),
        RoleMatrixStoredInvalidError(),
        TaskDeleteForbiddenError(),
        TaskNotDraftError(),
        TaskCreateInvalidError(),
        TaskCreateConflictError(),
        TaskCreateRequestTooLargeError(),
        TaskCreateAccountMismatchError(),
    ):
        assert error.message_key in catalog.keys()


def _write_catalog(root: Path, messages: dict[str, dict[str, str]]) -> None:
    for locale, entries in messages.items():
        folder = root / locale
        folder.mkdir(parents=True)
        (folder / "messages.json").write_text(json.dumps(entries), encoding="utf-8")


def test_catalog_with_different_key_sets_fails_to_load(tmp_path: Path) -> None:
    _write_catalog(
        tmp_path,
        {
            "zh-TW": {"common.ok": "成功", "common.extra": "多的"},
            "en": {"common.ok": "Success", "common.missing": "Missing"},
        },
    )

    with pytest.raises(MessageCatalogError) as excinfo:
        MessageCatalog.load(tmp_path)

    message = str(excinfo.value)
    assert "common.extra" in message
    assert "common.missing" in message


def test_catalog_missing_a_locale_file_fails_to_load(tmp_path: Path) -> None:
    _write_catalog(tmp_path, {"zh-TW": {"common.ok": "成功"}})

    with pytest.raises(MessageCatalogError):
        MessageCatalog.load(tmp_path)


def test_catalog_with_a_non_string_value_fails_to_load(tmp_path: Path) -> None:
    _write_catalog(
        tmp_path,
        {"zh-TW": {"common.ok": "成功"}, "en": {"common.ok": 1}},  # type: ignore[dict-item]
    )

    with pytest.raises(MessageCatalogError):
        MessageCatalog.load(tmp_path)


def test_translate_fills_named_params(tmp_path: Path) -> None:
    _write_catalog(
        tmp_path,
        {"zh-TW": {"task.missing": "找不到 {name}"}, "en": {"task.missing": "No {name}"}},
    )
    catalog = MessageCatalog.load(tmp_path)

    assert catalog.translate("task.missing", "en", {"name": "T1"}) == "No T1"
    assert catalog.translate("task.missing", "zh-TW", {"name": "T1"}) == "找不到 T1"


def test_translate_unknown_key_raises_key_error() -> None:
    with pytest.raises(KeyError):
        MessageCatalog.load().translate("common.no_such_key", "en")


@pytest.mark.parametrize(
    ("locale", "expected"),
    [
        ("en", "en"),
        ("zh-TW", "zh-TW"),
        (None, "en"),
        ("fr", "en"),
        ("EN", "en"),
        (1, "en"),
    ],
)
def test_effective_locale_falls_back_to_the_default(locale: object, expected: str) -> None:
    assert MessageCatalog.load().effective_locale(locale) == expected


# --- AppError family ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("error", "status_code", "code", "message_key"),
    [
        (NotFoundError(), 404, "NOT_FOUND", "common.not_found"),
        (NotAcceptableError(), 406, "NOT_ACCEPTABLE", "common.not_acceptable"),
        (DatabaseUnavailableError(), 503, "DATABASE_UNAVAILABLE", "common.database_unavailable"),
        (PermissionDeniedError(), 403, "PERMISSION_DENIED", "common.permission_denied"),
    ],
)
def test_app_errors_carry_status_code_and_message_key(
    error: AppError, status_code: int, code: str, message_key: str
) -> None:
    assert isinstance(error, AppError)
    assert error.status_code == status_code
    assert error.code == code
    assert error.message_key == message_key
    assert error.params == {}


def test_app_error_keeps_params() -> None:
    assert NotFoundError(params={"name": "T1"}).params == {"name": "T1"}
