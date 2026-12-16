"""How a rule problem of the task module becomes an envelope item (api-agent-rules A7).

Task creation and the task settings report the same rule codes, so the item shape and the
fixed English message of each code live here once. The path is joined with dots from its
first step; no submitted value, column, key or file name is ever part of an item.
"""

from collections.abc import Sequence

from app.core.schemas import ErrorDetail
from app.modules.task.task_create_rules import CreateProblem

__all__ = ["CONFIG_MESSAGE", "PROBLEM_MESSAGES", "problem_detail", "problem_details"]

PROBLEM_MESSAGES: dict[str, str] = {
    "blank": "Must not be blank",
    "too_long": "Is longer than allowed",
    "unknown_option": "Is not one of the creation options",
    "duplicate": "Is chosen more than once",
    "output_outside_category": "Does not belong to a chosen category",
    "single_selection_exceeded": "Allows only one output type in a single-choice category",
    "input_count_mismatch": "The input columns do not match the input type",
    "not_a_column": "Is not a column of the dataset",
    "list_title_column": "The list-title column must stay in use and not be an output",
    "role_not_allowed": "An output column cannot be used here",
    "too_few_records": "The dataset has too few records",
    "out_of_range": "Must be at least 1 and less than datasetRecordCount",
    "too_many_attachments": "Has more attachments than allowed",
    "unsupported_format": "Attachments must be PDF, PNG, JPEG, WebP or Markdown",
    "too_large": "The attachment is larger than allowed",
    "invalid_characters": "Contains control characters",
}
"""The fixed English message of each rule code."""

CONFIG_MESSAGE = "The task configuration does not pass the checks"
"""The message of every problem of a whole configuration, whatever its code."""


def problem_detail(problem: CreateProblem) -> ErrorDetail:
    """Return the envelope item of one problem: ``body``, the dotted path and the code.

    An ``unknown_key`` problem's last step is the key the caller sent, so the item names
    the object that holds it instead; every other step is a declared name or an index.
    """
    path = problem.path[:-1] if problem.code == "unknown_key" else problem.path
    return ErrorDetail(
        location="body",
        field=".".join(str(step) for step in path),
        code=problem.code,
        message=PROBLEM_MESSAGES.get(problem.code, CONFIG_MESSAGE),
    )


def problem_details(problems: Sequence[CreateProblem]) -> list[ErrorDetail]:
    """Return the envelope items of ``problems``, in order."""
    return [problem_detail(problem) for problem in problems]
