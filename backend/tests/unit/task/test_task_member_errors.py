"""Unit tests for the task settings-section and member errors (api-contract §錯誤碼與訊息).

Each new error maps to its code, HTTP status and message key, and both languages' messages
are exactly the contract's. Only ``TASK_MEMBER_INVALID`` carries item problems. The new
rule codes have the contract's fixed English messages outside a task configuration; a
configuration's own ``required`` and ``below_minimum`` keep the configuration message.
"""

import pytest

from app.core.errors import AppError
from app.core.i18n import MessageCatalog
from app.core.schemas import ErrorDetail
from app.modules.task.errors import (
    TaskGuidelineLockedError,
    TaskIsolationOffUnconfirmedError,
    TaskLastLeaderError,
    TaskMemberAccountUnavailableError,
    TaskMemberDuplicateError,
    TaskMemberInvalidError,
    TaskMemberInvitationNotSentError,
    TaskMemberInvitationUnavailableError,
)
from app.modules.task.service.problems import (
    CONFIG_MESSAGE,
    SECTION_PROBLEM_MESSAGES,
    problem_detail,
)
from app.modules.task.task_create_rules import CreateProblem

CASES: list[tuple[type[AppError], int, str, str, str, str]] = [
    (
        TaskGuidelineLockedError,
        409,
        "TASK_GUIDELINE_LOCKED",
        "task.guideline_locked",
        "這個任務的標記說明已不能編輯。",
        "This task's guideline can no longer be edited.",
    ),
    (
        TaskIsolationOffUnconfirmedError,
        409,
        "TASK_ISOLATION_OFF_UNCONFIRMED",
        "task.isolation_off_unconfirmed",
        "關掉資料隔離要先確認，這次的變更沒有儲存。",
        "Turning off data isolation needs your confirmation first, so your changes weren't saved.",
    ),
    (
        TaskMemberInvalidError,
        400,
        "TASK_MEMBER_INVALID",
        "task.member_invalid",
        "成員資料沒有通過檢查。",
        "The member details didn't pass the checks.",
    ),
    (
        TaskMemberDuplicateError,
        409,
        "TASK_MEMBER_DUPLICATE",
        "task.member_duplicate",
        "這個人已經是這個任務的這個角色，或已經被邀請過。",
        "This person already has this role in the task or has already been invited to it.",
    ),
    (
        TaskMemberAccountUnavailableError,
        409,
        "TASK_MEMBER_ACCOUNT_UNAVAILABLE",
        "task.member_account_unavailable",
        "這個帳號目前無法加入任務。",
        "This account can't be added to the task right now.",
    ),
    (
        TaskLastLeaderError,
        409,
        "TASK_LAST_LEADER",
        "task.last_leader",
        "最後一位專案負責人不能停用或移除。",
        "The last project leader can't be disabled or removed.",
    ),
    (
        TaskMemberInvitationUnavailableError,
        409,
        "TASK_MEMBER_INVITATION_UNAVAILABLE",
        "task.member_invitation_unavailable",
        "這個平台沒有設定寄信服務，無法寄送邀請。",
        "This platform has no mail service set up, so invitations can't be sent.",
    ),
    (
        TaskMemberInvitationNotSentError,
        503,
        "TASK_MEMBER_INVITATION_NOT_SENT",
        "task.member_invitation_not_sent",
        "邀請沒有寄出，請稍後再試。",
        "The invitation wasn't sent. Try again later.",
    ),
]

RULE_MESSAGES: list[tuple[str, str]] = [
    ("unknown_attachment", "Is not an attachment of the current guideline"),
    ("below_minimum", "Must be at least 2"),
    ("required", "At least one reviewer is required"),
    ("not_assignable", "Is not an active reviewer of this task"),
    ("no_plain_reviewer", "At least one reviewer must not be an arbiter"),
    ("invalid_email", "Is not a valid email address"),
]


@pytest.mark.parametrize(("error", "status", "code", "key", "zh_tw", "en"), CASES)
def test_each_error_has_the_contract_code_status_key_and_messages(
    error: type[AppError], status: int, code: str, key: str, zh_tw: str, en: str
) -> None:
    catalog = MessageCatalog.load()

    assert error.status_code == status
    assert error.code == code
    assert error.message_key == key
    assert catalog.translate(key, "zh-TW") == zh_tw
    assert catalog.translate(key, "en") == en


def test_only_the_member_invalid_error_carries_item_problems() -> None:
    detail = ErrorDetail(
        location="body", field="email", code="invalid_email", message="Is not a valid email"
    )

    assert TaskMemberInvalidError(errors=[detail]).errors == (detail,)
    with pytest.raises(ValueError, match="only 400 or 422"):
        TaskMemberDuplicateError(errors=[detail])


@pytest.mark.parametrize(("code", "message"), RULE_MESSAGES)
def test_each_new_rule_code_has_its_fixed_english_message(code: str, message: str) -> None:
    assert SECTION_PROBLEM_MESSAGES[code] == message
    item = problem_detail(CreateProblem(path=("reviewers", 0, "membershipId"), code=code))
    assert item.message == message
    assert item.field == "reviewers.0.membershipId"


@pytest.mark.parametrize("code", ["required", "below_minimum"])
@pytest.mark.parametrize(
    "path",
    [("config", "outputs", 0, "config", "min"), ("payload", "config", "outputs", 0, "config")],
)
def test_a_configuration_problem_keeps_the_configuration_message(
    code: str, path: tuple[str | int, ...]
) -> None:
    assert problem_detail(CreateProblem(path=path, code=code)).message == CONFIG_MESSAGE
