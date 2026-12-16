"""Unit tests for the task-settings errors (api-contract §錯誤碼與訊息; design D8).

Each error maps to its code, HTTP status and message key, and both languages' messages are
exactly the contract's. ``TASK_NOT_DRAFT`` keeps its code and status, and now says the task
is no longer a draft rather than that it cannot be deleted.
"""

import pytest

from app.core.errors import AppError
from app.core.i18n import MessageCatalog
from app.core.schemas import ErrorDetail
from app.modules.task.errors import (
    TaskNotDraftError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
    TaskSettingsRequestTooLargeError,
    TaskSettingsResetUnconfirmedError,
)

CASES: list[tuple[type[AppError], int, str, str, str]] = [
    (
        TaskSettingsInvalidError,
        400,
        "TASK_SETTINGS_INVALID",
        "設定內容沒有通過檢查。",
        "The settings didn't pass the checks.",
    ),
    (
        TaskSettingsConflictError,
        409,
        "TASK_SETTINGS_CONFLICT",
        "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。",
        "This section was updated while you were editing, so your changes weren't saved.",
    ),
    (
        TaskSettingsResetUnconfirmedError,
        409,
        "TASK_SETTINGS_RESET_UNCONFIRMED",
        "這次儲存會重設其他設定，確認之後才能儲存。",
        "This save resets other settings, so it needs your confirmation first.",
    ),
    (
        TaskSettingsRequestTooLargeError,
        413,
        "TASK_SETTINGS_REQUEST_TOO_LARGE",
        "送出的設定超過大小上限。",
        "The settings sent are larger than allowed.",
    ),
    (
        TaskNotDraftError,
        409,
        "TASK_NOT_DRAFT",
        "任務已不是草稿，無法進行這項操作。",
        "This task is no longer a draft, so this can't be done.",
    ),
]


@pytest.mark.parametrize(("error", "status", "code", "zh_tw", "en"), CASES)
def test_each_error_has_the_contract_code_status_and_messages(
    error: type[AppError], status: int, code: str, zh_tw: str, en: str
) -> None:
    catalog = MessageCatalog.load()

    assert error.status_code == status
    assert error.code == code
    assert catalog.translate(error.message_key, "zh-TW") == zh_tw
    assert catalog.translate(error.message_key, "en") == en


def test_only_the_invalid_error_carries_item_problems() -> None:
    detail = ErrorDetail(location="body", field="name", code="blank", message="Must not be blank")

    assert TaskSettingsInvalidError(errors=[detail]).errors == (detail,)
    with pytest.raises(ValueError, match="only 400 or 422"):
        TaskSettingsConflictError(errors=[detail])
