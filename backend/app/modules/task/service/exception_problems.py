"""How what is wrong with a resolution becomes envelope items (api-agent-rules A7).

It stands apart from ``problems``, which an annotator's writes use too: nothing of theirs may lead
to a file that knows of disputes (Hard Rule 6).
"""

from collections.abc import Mapping, Sequence

from app.core.schemas import ErrorDetail
from app.modules.task.custom_answer import CustomError, CustomErrorCode
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES

__all__ = ["CUSTOM_PROBLEM_MESSAGES", "custom_error_details"]

_NOT_FROM_A_CONTROL: Mapping[CustomErrorCode, str] = {
    "place_required": "Has no place in the text",
    "not_connectable": "Is not one of the entities that could be chosen",
}
CUSTOM_PROBLEM_MESSAGES: Mapping[CustomErrorCode, str] = {
    **{code: text for code, text in ANSWER_PROBLEM_MESSAGES.items()},
    **_NOT_FROM_A_CONTROL,
}
"""The fixed English message of each code of an answer a project leader writes himself."""


def custom_error_details(errors: Sequence[CustomError]) -> list[ErrorDetail]:
    """Return the envelope items of what is wrong with an answer of his own, in order."""
    return [
        ErrorDetail(
            location="body",
            field=error.field,
            code=error.code,
            message=CUSTOM_PROBLEM_MESSAGES[error.code],
        )
        for error in errors
    ]
