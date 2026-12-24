"""The export errors carry the contract codes, statuses and both languages (api-contract §錯誤)."""

import pytest

from app.core.errors import AppError
from app.core.i18n import MessageCatalog
from app.modules.task.errors import TaskExportConflictError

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
]


@pytest.mark.parametrize(("error", "status", "code", "key", "zh_tw", "en"), CASES)
def test_each_error_has_the_contract_code_status_and_messages(
    error: type[AppError], status: int, code: str, key: str, zh_tw: str, en: str
) -> None:
    catalog = MessageCatalog.load()

    assert (error.status_code, error.code, error.message_key) == (status, code, key)
    assert catalog.translate(key, "zh-TW") == zh_tw
    assert catalog.translate(key, "en") == en
