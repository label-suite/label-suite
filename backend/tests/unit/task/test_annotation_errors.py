"""The refusals of a write of an answer (annotation-submission and annotation-answer-lock
api-contract §錯誤), of a review (annotation-review-unit and annotation-review-submission
api-contract §錯誤), of a ruling (annotation-arbitration and leader-rulings api-contract §錯誤)
and of a resolution of an exception (final-exceptions api-contract §錯誤)."""

import typing

import pytest

from app.core.errors import AppError
from app.modules.task.answer_check import AnswerError, AnswerErrorCode
from app.modules.task.errors import (
    AnnotationAlreadySubmittedError,
    AnnotationFinalizedError,
    AnnotationInReviewError,
    AnnotationInvalidError,
    AnnotationRequestTooLargeError,
    AnnotationRoundClosedError,
    AnnotationSubmissionFinalError,
    AnnotationVersionConflictError,
    ArbitrationAlreadyRuledError,
    ArbitrationConflictError,
    ArbitrationInvalidError,
    ArbitrationNotAllowedError,
    ArbitrationReviewChangedError,
    ExceptionAlreadyResolvedError,
    ExceptionConflictError,
    ExceptionEntitiesChangedError,
    ExceptionInvalidError,
    LeaderRulingNotOpenError,
    ReviewAnswerChangedError,
    ReviewDraftConflictError,
    ReviewInvalidError,
    ReviewOwnItemPendingError,
    ReviewSubmissionConflictError,
    ReviewUnitNotReviewableError,
)
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES, answer_error_details

CASES: list[tuple[type[AppError], int, str, str, str, str]] = [
    (
        LeaderRulingNotOpenError,
        409,
        "LEADER_RULING_NOT_OPEN",
        "task.leader_ruling_not_open",
        "現在有仲裁者可以裁定這個單位，這次沒有存入。",
        "An arbiter can rule on this unit now, so nothing was saved.",
    ),
    (
        ExceptionAlreadyResolvedError,
        409,
        "EXCEPTION_ALREADY_RESOLVED",
        "task.exception_already_resolved",
        "這個審核單位的處置在你開啟之後有變動，這次沒有存入。請重新載入後再處置。",
        "Something in this review unit changed after you opened it, so nothing was saved. Reload "
        "and decide again.",
    ),
    (
        ExceptionEntitiesChangedError,
        409,
        "EXCEPTION_ENTITIES_CHANGED",
        "task.exception_entities_changed",
        "用到的實體在你開啟之後有變動，這次沒有存入。清單已經更新，請看過再確認一次。",
        "The entities used here changed after you opened this, so nothing was saved. The list is "
        "up to date now; check it and confirm again.",
    ),
    (
        ExceptionInvalidError,
        400,
        "EXCEPTION_INVALID",
        "task.exception_invalid",
        "這個處置不能用在這一項，或答案不符合任務設定，這次沒有存入。",
        "This decision can't be used here or the answer doesn't fit this task, so nothing was "
        "saved.",
    ),
    (
        ExceptionConflictError,
        409,
        "EXCEPTION_CONFLICT",
        "task.exception_conflict",
        "這個單位剛才有變動，這次沒有存入。請重新載入。",
        "This unit has just changed, so nothing was saved. Please reload.",
    ),
    (
        ArbitrationNotAllowedError,
        409,
        "ARBITRATION_NOT_ALLOWED",
        "task.arbitration_not_allowed",
        "你現在不能仲裁這個單位，這次沒有送出。",
        "You can't arbitrate this unit right now, so your ruling was not submitted.",
    ),
    (
        ArbitrationAlreadyRuledError,
        409,
        "ARBITRATION_ALREADY_RULED",
        "task.arbitration_already_ruled",
        "這個單位已經有人裁定，這次沒有送出。",
        "Someone has already ruled on this unit, so your ruling was not submitted.",
    ),
    (
        ArbitrationReviewChangedError,
        409,
        "ARBITRATION_REVIEW_CHANGED",
        "task.arbitration_review_changed",
        "審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。",
        "The reviewer has just changed this review, so your ruling was not submitted. "
        "Reload and read it before you decide.",
    ),
    (
        ArbitrationInvalidError,
        400,
        "ARBITRATION_INVALID",
        "task.arbitration_invalid",
        "有爭議項目還沒裁定，或選的合不起來，這次沒有送出。",
        "Some dispute items are undecided or don't work together, so your ruling was not "
        "submitted.",
    ),
    (
        ArbitrationConflictError,
        409,
        "ARBITRATION_CONFLICT",
        "task.arbitration_conflict",
        "這個單位剛才有變動，這次沒有送出。請重新載入。",
        "This unit has just changed, so your ruling was not submitted. Please reload.",
    ),
    (
        AnnotationInvalidError,
        400,
        "ANNOTATION_INVALID",
        "annotation.invalid",
        "有作答還沒完成或不符合任務設定，這次沒有存入。",
        "Some answers are missing or don't fit this task, so nothing was saved.",
    ),
    (
        AnnotationVersionConflictError,
        409,
        "ANNOTATION_VERSION_CONFLICT",
        "annotation.version_conflict",
        "這一筆已經在別的視窗更新，這次的內容沒有存入。",
        "This item was updated in another window, so your input wasn't saved.",
    ),
    (
        AnnotationRoundClosedError,
        409,
        "ANNOTATION_ROUND_CLOSED",
        "annotation.round_closed",
        "這一回合已經結束，不能再修改或送出。",
        "This round has ended. You can no longer change or submit.",
    ),
    (
        AnnotationFinalizedError,
        409,
        "ANNOTATION_FINALIZED",
        "annotation.finalized",
        "此標記結果已定稿，無法再修改或送出。",
        "This annotation is finalized and can no longer be edited or submitted.",
    ),
    (
        AnnotationInReviewError,
        409,
        "ANNOTATION_IN_REVIEW",
        "annotation.in_review",
        "此標記已進入審核，無法再修改或送出。",
        "This annotation is under review and can no longer be edited or submitted.",
    ),
    (
        AnnotationSubmissionFinalError,
        409,
        "ANNOTATION_SUBMISSION_FINAL",
        "annotation.submission_final",
        "這一筆已經送出，不能再改。",
        "This item has been submitted and can no longer be changed.",
    ),
    (
        AnnotationAlreadySubmittedError,
        409,
        "ANNOTATION_ALREADY_SUBMITTED",
        "annotation.already_submitted",
        "這一筆已經送出，沒有另存草稿。",
        "This item has already been submitted, so no draft was saved.",
    ),
    (
        AnnotationRequestTooLargeError,
        413,
        "ANNOTATION_REQUEST_TOO_LARGE",
        "annotation.request_too_large",
        "作答內容超過大小上限，這次沒有存入。",
        "The answer is larger than allowed, so nothing was saved.",
    ),
    (
        ReviewOwnItemPendingError,
        409,
        "REVIEW_OWN_ITEM_PENDING",
        "task.review_own_item_pending",
        "先送出自己的標記，才能審核這一筆",
        "Submit your own annotation before reviewing this item",
    ),
    (
        ReviewUnitNotReviewableError,
        409,
        "REVIEW_UNIT_NOT_REVIEWABLE",
        "task.review_unit_not_reviewable",
        "這個審核單位現在不能審核，決策沒有存下來。",
        "This review unit can't be reviewed right now, so nothing was saved.",
    ),
    (
        ReviewDraftConflictError,
        409,
        "REVIEW_DRAFT_CONFLICT",
        "task.review_draft_conflict",
        "這個單位在其他分頁已有較新的決策，這次沒有存下來。請重新載入。",
        "This unit has newer decisions from another tab, so nothing was saved this time. "
        "Please reload.",
    ),
    (
        ReviewInvalidError,
        400,
        "REVIEW_INVALID",
        "task.review_invalid",
        "有輸出類型的決策或答案還沒完成，這次沒有送出。",
        "Some decisions or answers are not complete, so your review was not submitted.",
    ),
    (
        ReviewAnswerChangedError,
        409,
        "REVIEW_ANSWER_CHANGED",
        "task.review_answer_changed",
        "標記員剛才改了答案，這次沒有送出。請重新載入，看過新的答案再決定。",
        "The annotator has just changed this answer, so your review was not submitted. "
        "Reload and read the new answer before you decide.",
    ),
    (
        ReviewSubmissionConflictError,
        409,
        "REVIEW_SUBMISSION_CONFLICT",
        "task.review_submission_conflict",
        "這個單位剛才有變動，這次沒有寫入。請重新載入。",
        "This unit has just changed, so nothing was saved this time. Please reload.",
    ),
]
"""Every error with its status, code, message key and message in both languages."""


@pytest.mark.parametrize(("error", "status", "code", "key", "_zh_tw", "_en"), CASES)
def test_each_error_has_the_code_and_status_of_the_contract(
    error: type[AppError], status: int, code: str, key: str, _zh_tw: str, _en: str
) -> None:
    """``test_i18n.py`` compares the messages."""
    assert (error.status_code, error.code, error.message_key) == (status, code, key)


def test_every_code_has_a_fixed_message() -> None:
    assert set(ANSWER_PROBLEM_MESSAGES) == set(typing.get_args(AnswerErrorCode.__value__))


def test_an_error_names_its_place_its_code_and_the_fixed_message() -> None:
    [detail] = answer_error_details([AnswerError("outputs.0.bypassReason", "too_long")])

    assert detail.model_dump() == {
        "location": "body",
        "field": "outputs.0.bypassReason",
        "code": "too_long",
        "message": "Is longer than allowed",
    }
