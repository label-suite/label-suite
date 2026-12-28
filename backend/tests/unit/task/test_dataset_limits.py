"""The dataset limits the New Task page is told are the ones the import enforces.

Modules do not import each other's constants (ADR-003 D12), so the numbers are written twice
and compared here. The review outcomes and problem codes that cross the border are compared
for the same reason.
"""

from typing import get_args

from app.modules.dataset import classification, record_reader
from app.modules.dataset import reading_rules as rules
from app.modules.dataset.value_sets import REVIEW_OUTCOMES
from app.modules.task import creation_options as options
from app.modules.task.schemas import ReviewOutcome
from app.modules.task.schemas import dataset as schemas
from app.modules.task.service.problems import DATASET_PROBLEM_MESSAGES, PROBLEM_MESSAGES
from app.modules.task.task_create_rules import DatasetCreateProblemCode


def test_the_limits_are_the_same_numbers() -> None:
    assert {
        "files": options.DATASET_FILES_MAX_COUNT,
        "files of a replacement": schemas.SOURCE_FILES_MAX_COUNT,
        "file": options.DATASET_FILE_MAX_BYTES,
        "total": options.DATASET_TOTAL_MAX_BYTES,
        "most": options.DATASET_MAX_RECORDS,
        "fewest": options.DATASET_MIN_RECORDS,
        "record": options.DATASET_RECORD_MAX_BYTES,
        "columns": options.DATASET_MAX_COLUMNS,
        "reasons": options.REVIEW_BASIS_MAX_LENGTH,
    } == {
        "files": rules.MAX_FILES,
        "files of a replacement": rules.MAX_FILES,
        "file": rules.MAX_FILE_BYTES,
        "total": rules.MAX_TOTAL_BYTES,
        "most": rules.MAX_RECORDS,
        "fewest": rules.MIN_RECORDS,
        "record": rules.MAX_RECORD_BYTES,
        "columns": rules.MAX_COLUMNS,
        "reasons": classification.REVIEW_BASIS_MAX_LENGTH,
    }


def test_the_review_outcomes_are_the_same() -> None:
    assert get_args(ReviewOutcome) == REVIEW_OUTCOMES


def test_every_code_of_an_import_has_a_message() -> None:
    codes = {
        *get_args(record_reader.FileErrorCode.__value__),
        *get_args(record_reader.RecordProblemCode.__value__),
        *get_args(classification.PublicNeedCode.__value__),
        *get_args(DatasetCreateProblemCode),
    }

    assert set(get_args(DatasetCreateProblemCode)) == set(DATASET_PROBLEM_MESSAGES)
    assert codes <= set(DATASET_PROBLEM_MESSAGES) | set(PROBLEM_MESSAGES)
