"""The messages of the refusals of an answer, in Traditional Chinese and English."""

__all__ = ["ANNOTATION_MESSAGES"]

ANNOTATION_MESSAGES: dict[str, tuple[str, str]] = {
    "annotation.invalid": (
        "有作答還沒完成或不符合任務設定，這次沒有存入。",
        "Some answers are missing or don't fit this task, so nothing was saved.",
    ),
    "annotation.version_conflict": (
        "這一筆已經在別的視窗更新，這次的內容沒有存入。",
        "This item was updated in another window, so your input wasn't saved.",
    ),
    "annotation.round_closed": (
        "這一回合已經結束，不能再修改或送出。",
        "This round has ended. You can no longer change or submit.",
    ),
    "annotation.submission_final": (
        "這一筆已經送出，不能再改。",
        "This item has been submitted and can no longer be changed.",
    ),
    "annotation.already_submitted": (
        "這一筆已經送出，沒有另存草稿。",
        "This item has already been submitted, so no draft was saved.",
    ),
    "annotation.request_too_large": (
        "作答內容超過大小上限，這次沒有存入。",
        "The answer is larger than allowed, so nothing was saved.",
    ),
}
