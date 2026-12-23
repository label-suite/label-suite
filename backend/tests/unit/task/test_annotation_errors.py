"""The refusals of a write of an answer (annotation-submission api-contract §錯誤)."""

import typing

import pytest

from app.core.errors import AppError
from app.modules.task.answer_check import AnswerError, AnswerErrorCode
from app.modules.task.errors import (
    AnnotationAlreadySubmittedError,
    AnnotationInvalidError,
    AnnotationRequestTooLargeError,
    AnnotationRoundClosedError,
    AnnotationSubmissionFinalError,
    AnnotationVersionConflictError,
)
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES, answer_error_details


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (AnnotationInvalidError, 400, "ANNOTATION_INVALID"),
        (AnnotationVersionConflictError, 409, "ANNOTATION_VERSION_CONFLICT"),
        (AnnotationRoundClosedError, 409, "ANNOTATION_ROUND_CLOSED"),
        (AnnotationSubmissionFinalError, 409, "ANNOTATION_SUBMISSION_FINAL"),
        (AnnotationAlreadySubmittedError, 409, "ANNOTATION_ALREADY_SUBMITTED"),
        (AnnotationRequestTooLargeError, 413, "ANNOTATION_REQUEST_TOO_LARGE"),
    ],
)
def test_each_error_has_the_code_and_status_of_the_contract(
    error: type[AppError], status: int, code: str
) -> None:
    assert (error.status_code, error.code) == (status, code)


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
