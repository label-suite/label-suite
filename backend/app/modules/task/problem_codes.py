"""The rule codes of the task module's requests, by the request that reports them.

Only names: which rule a code stands for is in the module that checks it, and the fixed English
message of each is in ``service/problems.py``.
"""

from typing import Literal

__all__ = [
    "ClosureProblemCode",
    "CreateProblemCode",
    "DatasetCreateProblemCode",
    "PublicationProblemCode",
    "SectionProblemCode",
]

CreateProblemCode = Literal[
    "blank",
    "too_long",
    "unknown_option",
    "duplicate",
    "output_outside_category",
    "single_selection_exceeded",
    "input_count_mismatch",
    "not_a_column",
    "list_title_column",
    "role_not_allowed",
    "too_few_records",
    "out_of_range",
    "too_many_attachments",
    "unsupported_format",
    "too_large",
    "invalid_characters",
]
"""The rule codes of a create request and of the task settings; ``config`` problems keep
their own codes."""

SectionProblemCode = Literal[
    "unknown_attachment",
    "below_minimum",
    "required",
    "not_assignable",
    "no_plain_reviewer",
    "invalid_email",
    "threshold_not_allowed",
    "threshold_out_of_range",
]
"""The rule codes only the settings sections and the member requests report."""

DatasetCreateProblemCode = Literal[
    "incomplete_dataset",
    "evidence_mismatch",
    "review_contradicts_classification",
    "several_split_columns",
    "unclassified_column",
    "role_not_public",
    "list_title_not_public",
    "thread_field_not_public",
    "total_too_large",
    "too_many_records",
    "not_utf8",
    "invalid_json",
    "record_source_missing",
    "columns_differ",
    "too_many_columns",
    "column_name_too_long",
    "duplicate_field",
    "record_too_large",
    "too_deep",
    "unsupported_number",
    "unknown_split",
    "missing_value",
    "dataset_required",
    "dataset_unchanged",
    "unknown_source",
    "row_source_fixed",
    "too_many_files",
]
"""The rule codes only a dataset reports, sent with a create request or changed later; the last
five are of a change (#1200)."""

PublicationProblemCode = Literal[
    "note_required",
    "note_not_allowed",
    "annotators_short",
    "reviewers_short",
    "non_arbiter_reviewers_short",
    "official_pool_short",
    "dataset_missing",
    "dataset_not_ready",
    "missing_answer_total",
    "missing_answer",
    "iaa_not_computed",
]
"""The rule codes only publishing reports: the revision notes, the conditions, whose path is
empty, and where a test set lacks answers."""

ClosureProblemCode = Literal[
    "reason_not_allowed",
    "work_not_submitted",
    "reviews_not_final",
    "disputes_open",
    "exceptions_open",
    "quality_not_ready",
]
"""The rule codes only closing a task's cycle reports: the reason, then the conditions, whose
path is empty."""
