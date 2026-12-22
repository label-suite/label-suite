"""How a rule problem of the task module becomes an envelope item (api-agent-rules A7).

Task creation and the task settings report the same rule codes, so the item shape and the
fixed English message of each code live here once. The path is joined with dots from its
first step; no submitted value, column, key or file name is ever part of an item.

The settings sections and the member requests add their own rule codes
(``SECTION_PROBLEM_MESSAGES``), and so do publishing (``PUBLICATION_PROBLEM_MESSAGES``) and
closing a cycle (``CLOSURE_PROBLEM_MESSAGES``), whose conditions have an empty path and never
say how many are missing. ``required`` and
``below_minimum`` are also codes of a task configuration's own checks, so a problem inside a
configuration keeps the messages it had before: those two read as ``CONFIG_MESSAGE`` there.
"""

from collections.abc import Sequence

from app.core.schemas import ErrorDetail
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "CLOSURE_PROBLEM_MESSAGES",
    "CONFIG_MESSAGE",
    "PROBLEM_MESSAGES",
    "PUBLICATION_PROBLEM_MESSAGES",
    "SECTION_PROBLEM_MESSAGES",
    "problem_detail",
    "problem_details",
]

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

SECTION_PROBLEM_MESSAGES: dict[str, str] = {
    "unknown_attachment": "Is not an attachment of the current guideline",
    "below_minimum": "Must be at least 2",
    "required": "At least one reviewer is required",
    "not_assignable": "Is not an active reviewer of this task",
    "no_plain_reviewer": "At least one reviewer must not be an arbiter",
    "invalid_email": "Is not a valid email address",
    "threshold_not_allowed": "This output type does not take a target threshold",
    "threshold_out_of_range": "Must be between 0 and 1",
}
"""The fixed English message of each rule code of the settings sections and members; used
only outside a task configuration."""

PUBLICATION_PROBLEM_MESSAGES: dict[str, str] = {
    "note_required": "This revision note is required",
    "note_not_allowed": "This publication does not take this revision note",
    "annotators_short": "The task has too few active annotators",
    "reviewers_short": "The review roster has no active reviewer",
    "non_arbiter_reviewers_short": "Every active reviewer on the roster is an arbiter",
    "official_pool_short": "Too few items are left for the official run",
    "dataset_missing": "The task has no dataset yet",
    "dataset_not_ready": "The dataset cannot be published now",
    "iaa_not_computed": "The agreement of the latest round is not computed yet",
}
"""The fixed English message of each rule code only publishing reports."""

CLOSURE_PROBLEM_MESSAGES: dict[str, str] = {
    "reason_not_allowed": "Completing a task does not take a reason",
    "work_not_submitted": "Some annotation work is not submitted yet",
    "reviews_not_final": "Some reviews are not final yet",
    "disputes_open": "Some disputes are not settled yet",
    "exceptions_open": "Some exceptions are not handled yet",
    "quality_not_ready": "The agreement of the latest round is not computed yet",
}
"""The fixed English message of each rule code only closing a cycle reports."""

CONFIG_MESSAGE = "The task configuration does not pass the checks"
"""The message of a configuration problem whose code has no message of its own."""

_CONFIG_STEP = "config"
"""The path step under which a problem belongs to a task configuration: first in the
settings, second (after ``payload``) in a create request."""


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
        message=_message(problem),
    )


def _message(problem: CreateProblem) -> str:
    """Return the fixed message of ``problem``'s code, by where the problem sits."""
    if problem.code in PROBLEM_MESSAGES:
        return PROBLEM_MESSAGES[problem.code]
    if _CONFIG_STEP in problem.path[:2]:
        return CONFIG_MESSAGE
    own = {
        **SECTION_PROBLEM_MESSAGES,
        **PUBLICATION_PROBLEM_MESSAGES,
        **CLOSURE_PROBLEM_MESSAGES,
    }
    return own.get(problem.code, CONFIG_MESSAGE)


def problem_details(problems: Sequence[CreateProblem]) -> list[ErrorDetail]:
    """Return the envelope items of ``problems``, in order."""
    return [problem_detail(problem) for problem in problems]
