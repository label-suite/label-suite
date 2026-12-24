"""How a rule problem of the task module becomes an envelope item (api-agent-rules A7).

Task creation and the task settings report the same rule codes, so the item shape and the
fixed English message of each code live here once. The path is joined with dots from its
first step; no submitted value, column, key or file name is ever part of an item.

The settings sections and the member requests add their own rule codes
(``SECTION_PROBLEM_MESSAGES``), and so do publishing (``PUBLICATION_PROBLEM_MESSAGES``) and
closing a cycle (``CLOSURE_PROBLEM_MESSAGES``), whose conditions have an empty path and never
say how many are missing; only the missing answers of a test set have their number and rows in
the path. ``required`` and
``below_minimum`` are also codes of a task configuration's own checks, so a problem inside a
configuration keeps the messages it had before: those two read as ``CONFIG_MESSAGE`` there.
"""

from collections.abc import Mapping, Sequence

from app.core.schemas import ErrorDetail
from app.modules.task.answer_check import AnswerError, AnswerErrorCode
from app.modules.task.schemas import DATASET_FILES
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "ANSWER_PROBLEM_MESSAGES",
    "CLOSURE_PROBLEM_MESSAGES",
    "CONFIG_MESSAGE",
    "DATASET_PROBLEM_MESSAGES",
    "PROBLEM_MESSAGES",
    "PUBLICATION_PROBLEM_MESSAGES",
    "SECTION_PROBLEM_MESSAGES",
    "answer_error_details",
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
    "list_title_column": "Without a role, only a column named id can be the list title",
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

DATASET_PROBLEM_MESSAGES: dict[str, str] = {
    "incomplete_dataset": "Send the classification and the source files together, one for each",
    "evidence_mismatch": "Each supporting document belongs to exactly one review",
    "review_contradicts_classification": "No column is classified as protected",
    "several_split_columns": "At most one column can be the data split",
    "unclassified_column": "The file has a column that is not classified",
    "role_not_public": "A column with a role must be public",
    "list_title_not_public": "The list-title column must be public",
    "thread_field_not_public": "The thread column must be public",
    "total_too_large": "The source files are larger than allowed together",
    "too_many_records": "The dataset has too many records",
    "not_utf8": "The file is not UTF-8 text",
    "invalid_json": "Is not JSON",
    "record_source_missing": "The file has no list of records at rowSource",
    "columns_differ": "The columns differ from those of the first file",
    "too_many_columns": "The file has more columns than allowed",
    "column_name_too_long": "The file has a column name that is longer than allowed",
    "duplicate_field": "An object has two fields of the same name",
    "record_too_large": "The record is larger than allowed",
    "too_deep": "The record nests deeper than allowed",
    "unsupported_number": "A number cannot be stored",
    "unknown_split": "The data split is not one of the accepted spellings",
    "missing_value": "A column used as input or evidence has no value",
    "dataset_required": "The task needs at least one source file",
    "dataset_unchanged": "The source files are the same as before",
    "unknown_source": "Is not a source file of the current dataset, or is out of order",
    "row_source_fixed": "Cannot change while an imported file is kept",
    "too_many_files": "The dataset has too many source files",
}
"""The fixed English message of each rule code only a dataset reports."""

_SOURCE_FILE_MESSAGES: dict[str, str] = {
    "unsupported_format": "Source files must be JSON",
    "too_large": "The source file is larger than allowed",
}
"""What two shared codes say about a source file instead of an attachment."""

PUBLICATION_PROBLEM_MESSAGES: dict[str, str] = {
    "note_required": "This revision note is required",
    "note_not_allowed": "This publication does not take this revision note",
    "annotators_short": "The task has too few active annotators",
    "reviewers_short": "The review roster has no active reviewer",
    "non_arbiter_reviewers_short": "Every active reviewer on the roster is an arbiter",
    "official_pool_short": "Too few items are left for the official run",
    "dataset_missing": "The task has no dataset yet",
    "dataset_not_ready": "The dataset cannot be published now",
    "missing_answer_total": "Test records have no answer; the path ends with how many",
    "missing_answer": "This test record has no answer",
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

ANSWER_PROBLEM_MESSAGES: Mapping[AnswerErrorCode, str] = {
    "settings_incomplete": "The task settings are incomplete, so there is nothing to answer",
    "invalid_shape": "Is missing, out of order or not of the expected form",
    "duplicate": "Is there more than once",
    "required": "Is not answered yet",
    "bypass_not_allowed": "Cannot be answered with unable to determine",
    "bypass_reason_required": "A reason is required",
    "unknown_option": "Is not one of the options in the task settings",
    "too_many": "Has more labels than allowed",
    "out_of_range": "Is outside the range of the dimension",
    "too_long": "Is longer than allowed",
    "segment_missing": "Names a part of the item that does not exist",
    "out_of_text": "Ends after the end of the text",
    "text_mismatch": "The text is not the one at this position",
    "overlap": "Overlaps another span",
    "input_missing": "The item has no content in one of its two parts",
    "not_answerable_yet": "Marking a conversation is not possible yet",
}
"""The fixed English message of each code of an annotator's answer."""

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
    if problem.path[:1] == (DATASET_FILES,) and problem.code in _SOURCE_FILE_MESSAGES:
        return _SOURCE_FILE_MESSAGES[problem.code]
    if problem.code in PROBLEM_MESSAGES:
        return PROBLEM_MESSAGES[problem.code]
    if _CONFIG_STEP in problem.path[:2]:
        return CONFIG_MESSAGE
    own = {
        **SECTION_PROBLEM_MESSAGES,
        **PUBLICATION_PROBLEM_MESSAGES,
        **CLOSURE_PROBLEM_MESSAGES,
        **DATASET_PROBLEM_MESSAGES,
    }
    return own.get(problem.code, CONFIG_MESSAGE)


def problem_details(problems: Sequence[CreateProblem]) -> list[ErrorDetail]:
    """Return the envelope items of ``problems``, in order."""
    return [problem_detail(problem) for problem in problems]


def answer_error_details(errors: Sequence[AnswerError]) -> list[ErrorDetail]:
    """Return the envelope items of what is wrong with an answer, in order."""
    return [
        ErrorDetail(
            location="body",
            field=error.field,
            code=error.code,
            message=ANSWER_PROBLEM_MESSAGES[error.code],
        )
        for error in errors
    ]
