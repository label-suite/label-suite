"""Unit tests for the task-settings and publication errors (api-contract §錯誤碼與訊息; D8).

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
    TaskPublicationConflictError,
    TaskPublicationInvalidError,
    TaskPublicationStateChangedError,
    TaskSettingsConflictError,
    TaskSettingsInvalidError,
    TaskSettingsRequestTooLargeError,
    TaskSettingsResetUnconfirmedError,
)
from app.modules.task.service.problems import CONFIG_MESSAGE, problem_details
from app.modules.task.task_create_rules import CreateProblem

CASES: list[tuple[type[AppError], int, str, str, str, str]] = [
    (
        TaskSettingsInvalidError,
        400,
        "TASK_SETTINGS_INVALID",
        "task.settings_invalid",
        "設定內容沒有通過檢查。",
        "The settings didn't pass the checks.",
    ),
    (
        TaskSettingsConflictError,
        409,
        "TASK_SETTINGS_CONFLICT",
        "task.settings_conflict",
        "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。",
        "This section was updated while you were editing, so your changes weren't saved.",
    ),
    (
        TaskSettingsResetUnconfirmedError,
        409,
        "TASK_SETTINGS_RESET_UNCONFIRMED",
        "task.settings_reset_unconfirmed",
        "這次儲存會重設其他設定，確認之後才能儲存。",
        "This save resets other settings, so it needs your confirmation first.",
    ),
    (
        TaskSettingsRequestTooLargeError,
        413,
        "TASK_SETTINGS_REQUEST_TOO_LARGE",
        "task.settings_request_too_large",
        "送出的設定超過大小上限。",
        "The settings sent are larger than allowed.",
    ),
    (
        TaskNotDraftError,
        409,
        "TASK_NOT_DRAFT",
        "task.not_draft",
        "任務已不是草稿，無法進行這項操作。",
        "This task is no longer a draft, so this can't be done.",
    ),
]

PUBLICATION_CASES: list[tuple[type[AppError], int, str, str, str, str]] = [
    (
        TaskPublicationInvalidError,
        400,
        "TASK_PUBLICATION_INVALID",
        "task.publication_invalid",
        "發布沒有通過檢查，任務沒有變動。",
        "Some checks didn't pass, so nothing was published.",
    ),
    (
        TaskPublicationStateChangedError,
        409,
        "TASK_PUBLICATION_STATE_CHANGED",
        "task.publication_state_changed",
        "這個任務剛剛有變動，這次沒有發布。請重新載入後再試一次。",
        "This task just changed, so nothing was published. Reload and try again.",
    ),
    (
        TaskPublicationConflictError,
        409,
        "TASK_PUBLICATION_CONFLICT",
        "task.publication_conflict",
        "這次送出的內容和先前的不同，沒有再發布一次。請重新載入後確認。",
        "This request doesn't match the one sent earlier, so nothing was published again. "
        "Reload to check.",
    ),
]

NOTE_CODES = ("note_required", "note_not_allowed", "too_long", "invalid_characters")
CONDITION_CODES = (
    "annotators_short",
    "reviewers_short",
    "non_arbiter_reviewers_short",
    "official_pool_short",
    "dataset_missing",
    "dataset_not_ready",
    "iaa_not_computed",
)


@pytest.mark.parametrize(
    ("error", "status", "code", "key", "zh_tw", "en"), [*CASES, *PUBLICATION_CASES]
)
def test_each_error_has_the_contract_code_status_and_messages(
    error: type[AppError], status: int, code: str, key: str, zh_tw: str, en: str
) -> None:
    catalog = MessageCatalog.load()

    assert error.status_code == status
    assert error.code == code
    assert error.message_key == key
    assert catalog.translate(key, "zh-TW") == zh_tw
    assert catalog.translate(key, "en") == en


def test_only_the_invalid_error_carries_item_problems() -> None:
    detail = ErrorDetail(location="body", field="name", code="blank", message="Must not be blank")

    assert TaskSettingsInvalidError(errors=[detail]).errors == (detail,)
    with pytest.raises(ValueError, match="only 400 or 422"):
        TaskSettingsConflictError(errors=[detail])


def test_a_publication_problem_names_its_field_and_code_with_a_fixed_message() -> None:
    notes = [CreateProblem(("revisionNotes", "priorRoundFindings"), code) for code in NOTE_CODES]
    conditions = [CreateProblem((), code) for code in CONDITION_CODES]

    details = problem_details([*notes, *conditions])

    assert [(item.location, item.field, item.code) for item in details] == [
        *(("body", "revisionNotes.priorRoundFindings", code) for code in NOTE_CODES),
        *(("body", "", code) for code in CONDITION_CODES),
    ]
    messages = [item.message for item in details]
    assert CONFIG_MESSAGE not in messages
    assert len(set(messages)) == len(messages)
    assert not any(character.isdigit() for message in messages for character in message)
    assert TaskPublicationInvalidError(errors=details).errors == tuple(details)
