"""How the API names what keeps a review from being sent (service layer).

It is a file of its own because the annotators' side uses ``problems``, and nothing of a review may
be reached from there (``tests/lint/test_annotation_list_readers.py``).
"""

from collections.abc import Mapping, Sequence

from app.core.schemas import ErrorDetail
from app.modules.task.review_outcome import ReviewProblem, ReviewProblemCode
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES

__all__ = ["REVIEW_PROBLEM_MESSAGES", "review_problem_details"]

REVIEW_PROBLEM_MESSAGES: Mapping[ReviewProblemCode, str] = {
    **{code: message for code, message in ANSWER_PROBLEM_MESSAGES.items()},
    "decision_required": "A decision is required",
    "answer_required": "An answer is required",
    "answer_unchanged": "The answer is the same as the annotator's",
}
"""The fixed English message of each code of a review."""


def review_problem_details(problems: Sequence[ReviewProblem]) -> list[ErrorDetail]:
    """Return the envelope items of what keeps a review from being sent, in order."""
    return [
        ErrorDetail(
            location="body",
            field=problem.field,
            code=problem.code,
            message=REVIEW_PROBLEM_MESSAGES[problem.code],
        )
        for problem in problems
    ]
