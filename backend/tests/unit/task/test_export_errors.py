"""The export errors carry the contract codes, statuses and both languages (api-contract §錯誤)."""

import pytest

from app.core.errors import AppError
from app.core.i18n import MessageCatalog
from app.modules.task.errors import (
    TaskExportConflictError,
    TaskExportDamagedError,
    TaskExportExpiredError,
    TaskExportFailedError,
    TaskExportNotReadyError,
    TaskExportRevokedError,
    TaskExportSourceDeletedError,
    TaskExportTooLargeError,
)

CASES: list[tuple[type[AppError], int, str, str, str, str]] = [
    (
        TaskExportConflictError,
        409,
        "TASK_EXPORT_CONFLICT",
        "task.export_conflict",
        "這次送出的內容和先前的不同，沒有再匯出一次。請重新載入後確認。",
        "This request doesn't match the one sent earlier, so nothing was exported again. "
        "Reload to check.",
    ),
    (
        TaskExportRevokedError,
        409,
        "TASK_EXPORT_REVOKED",
        "task.export_revoked",
        "這筆匯出已被撤銷，無法下載",
        "This export has been revoked and cannot be downloaded",
    ),
    (
        TaskExportSourceDeletedError,
        409,
        "TASK_EXPORT_SOURCE_DELETED",
        "task.export_source_deleted",
        "這筆匯出的來源資料已刪除，無法下載",
        "The source data of this export has been deleted, so it cannot be downloaded",
    ),
    (
        TaskExportExpiredError,
        409,
        "TASK_EXPORT_EXPIRED",
        "task.export_expired",
        "檔案已超過 30 日保存期限，無法下載，請重新匯出",
        "The file is past its 30-day retention period and cannot be downloaded. Please ex"
        "port again",
    ),
    (
        TaskExportNotReadyError,
        409,
        "TASK_EXPORT_NOT_READY",
        "task.export_not_ready",
        "檔案還在處理中，目前無法下載",
        "The file is still being prepared and cannot be downloaded yet",
    ),
    (
        TaskExportTooLargeError,
        409,
        "TASK_EXPORT_TOO_LARGE",
        "task.export_too_large",
        "匯出檔超過 1 GB，沒有產生檔案。請減少回合或縮小篩選範圍後再匯出。",
        "The export is over 1 GB, so no file was created. Select fewer rounds or narrow t"
        "he filters, then export again.",
    ),
    (
        TaskExportFailedError,
        409,
        "TASK_EXPORT_FAILED",
        "task.export_failed",
        "這筆匯出沒有完成，無法下載，請重新匯出",
        "This export did not finish, so it cannot be downloaded. Please export again",
    ),
    (
        TaskExportDamagedError,
        409,
        "TASK_EXPORT_DAMAGED",
        "task.export_damaged",
        "檔案驗證未通過，無法下載，請重新匯出",
        "The file did not pass verification and cannot be downloaded. Please export again",
    ),
]


@pytest.mark.parametrize(("error", "status", "code", "key", "zh_tw", "en"), CASES)
def test_each_error_has_the_contract_code_status_and_messages(
    error: type[AppError], status: int, code: str, key: str, zh_tw: str, en: str
) -> None:
    catalog = MessageCatalog.load()

    assert (error.status_code, error.code, error.message_key) == (status, code, key)
    assert catalog.translate(key, "zh-TW") == zh_tw
    assert catalog.translate(key, "en") == en
